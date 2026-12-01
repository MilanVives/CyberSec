#!/usr/bin/env python3
"""
Build office_incident.pcap -- the capture for the Chapter 10 lab (Part C).

The file is SYNTHETIC: every frame is assembled here, nothing was sniffed and
nothing was ever sent on a network. Only private and documentation addresses
(RFC 1918 / RFC 5737) and .example domains are used. Checksums, sequence numbers
and timings are valid, so Wireshark dissects it like a real capture.

Scenario (capture taken on the office switch mirror port, 10 minutes):
  * Normal office traffic: three PCs browse the company web shop (10.10.10.80)
    and look up a few everyday names.
  * PC 10.10.10.23 is infected with the trojan from Part B. Every 60 seconds it
    looks up update-check.example.net and "checks in" over HTTP (beaconing).
  * At 09:04:30 an outside host, 198.51.100.66, floods the web shop with TCP SYN
    packets for 15 seconds (SYN flood DoS) and never completes a handshake.
    A real customer PC (10.10.10.21) tries to open the shop during the flood:
    its SYNs go unanswered and are retransmitted until the flood stops.

Usage:  python3 make_capture.py [output.pcap]
"""

import random
import struct
import sys

random.seed(10)  # same file every time

START = 1796112000.0          # 2026-12-01 09:00:00 CET (08:00 UTC)
DURATION = 600.0

GW_MAC = bytes.fromhex("0a0010000001")
GW_IP = "10.10.10.1"          # router + DNS forwarder
SHOP_MAC = bytes.fromhex("0a0010000080")
SHOP_IP = "10.10.10.80"       # company web shop
PCS = {
    "10.10.10.21": bytes.fromhex("0a0010000021"),
    "10.10.10.22": bytes.fromhex("0a0010000022"),
    "10.10.10.23": bytes.fromhex("0a0010000023"),   # infected
}
INFECTED = "10.10.10.23"
C2_NAME, C2_IP = "update-check.example.net", "203.0.113.50"
ATTACKER = "198.51.100.66"
FLOOD_START, FLOOD_LEN, FLOOD_PPS = 270.0, 15.0, 300

NAMES = {
    "shop.example.com": SHOP_IP,
    "news.example.com": "192.0.2.10",
    "mail.example.com": "192.0.2.25",
    "weather.example.org": "192.0.2.77",
}
MAC_OF = {GW_IP: GW_MAC, SHOP_IP: SHOP_MAC, **PCS}

SYN, ACK, FIN, PSH, RST = 0x02, 0x10, 0x01, 0x08, 0x04


# --- packet builders (same approach as the CH01 generator) ------------------
def checksum(data: bytes) -> int:
    if len(data) % 2:
        data += b"\x00"
    total = sum((data[i] << 8) + data[i + 1] for i in range(0, len(data), 2))
    while total >> 16:
        total = (total & 0xFFFF) + (total >> 16)
    return (~total) & 0xFFFF


def ip4(a: str) -> bytes:
    return bytes(int(o) for o in a.split("."))


def ethernet(dst, src, payload, ethertype=0x0800):
    frame = dst + src + struct.pack("!H", ethertype) + payload
    return frame + b"\x00" * max(0, 60 - len(frame))


_ip_id = [0x3000]


def ip_packet(src, dst, proto, payload, ttl=64):
    _ip_id[0] = (_ip_id[0] + 1) & 0xFFFF
    h = struct.pack("!BBHHHBBH4s4s", 0x45, 0, 20 + len(payload), _ip_id[0],
                    0x4000, ttl, proto, 0, ip4(src), ip4(dst))
    h = h[:10] + struct.pack("!H", checksum(h)) + h[12:]
    return h + payload


def udp(src, dst, sport, dport, payload):
    ln = 8 + len(payload)
    pseudo = ip4(src) + ip4(dst) + struct.pack("!BBH", 0, 17, ln)
    cs = checksum(pseudo + struct.pack("!HHHH", sport, dport, ln, 0) + payload) or 0xFFFF
    return struct.pack("!HHHH", sport, dport, ln, cs) + payload


def tcp(src, dst, sport, dport, seq, ack, flags, payload=b"", window=64240, opts=b""):
    off = (20 + len(opts)) // 4
    h = struct.pack("!HHIIBBHHH", sport, dport, seq & 0xFFFFFFFF, ack & 0xFFFFFFFF,
                    off << 4, flags, window, 0, 0) + opts
    pseudo = ip4(src) + ip4(dst) + struct.pack("!BBH", 0, 6, len(h) + len(payload))
    h = h[:16] + struct.pack("!H", checksum(pseudo + h + payload)) + h[18:]
    return h + payload


MSS = struct.pack("!BBH", 2, 4, 1460) + b"\x01\x01\x04\x02"
frames = []  # (relative time, frame bytes)


def l2(src_ip, dst_ip):
    """MACs as seen on the mirror port: off-LAN hosts sit behind the gateway."""
    return MAC_OF.get(dst_ip, GW_MAC), MAC_OF.get(src_ip, GW_MAC)


def emit(t, src, dst, proto, payload, ttl=64):
    dmac, smac = l2(src, dst)
    frames.append((t, ethernet(dmac, smac, ip_packet(src, dst, proto, payload, ttl))))


def dns_lookup(t, client, name, addr):
    q = b"".join(bytes([len(p)]) + p.encode() for p in name.split(".")) + b"\x00"
    q += struct.pack("!HH", 1, 1)
    txid, sport = random.randint(1, 0xFFFF), random.randint(49152, 65000)
    emit(t, client, GW_IP, 17, udp(client, GW_IP, sport, 53,
         struct.pack("!HHHHHH", txid, 0x0100, 1, 0, 0, 0) + q))
    ans = struct.pack("!HHHHHH", txid, 0x8180, 1, 1, 0, 0) + q + \
        struct.pack("!HHHIH", 0xC00C, 1, 1, 300, 4) + ip4(addr)
    emit(t + 0.012, GW_IP, client, 17, udp(GW_IP, client, 53, sport, ans))
    return t + 0.015


def http_session(t, client, server, host, path, body, rtt=0.002, ttl=64):
    """Handshake, one GET, one response, clean close. Returns end time."""
    sport = random.randint(49152, 65000)
    c, s = random.getrandbits(32), random.getrandbits(32)
    req = (f"GET {path} HTTP/1.1\r\nHost: {host}\r\n"
           f"User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)\r\n"
           f"Accept: */*\r\nConnection: close\r\n\r\n").encode()
    resp = (b"HTTP/1.1 200 OK\r\nServer: nginx\r\nContent-Type: text/html\r\n"
            b"Content-Length: " + str(len(body)).encode() + b"\r\n\r\n" + body)
    emit(t, client, server, 6, tcp(client, server, sport, 80, c, 0, SYN, opts=MSS))
    t += rtt
    emit(t, server, client, 6, tcp(server, client, 80, sport, s, c + 1, SYN | ACK, opts=MSS), ttl)
    t += 0.0003
    emit(t, client, server, 6, tcp(client, server, sport, 80, c + 1, s + 1, ACK))
    t += 0.0008
    emit(t, client, server, 6, tcp(client, server, sport, 80, c + 1, s + 1, PSH | ACK, req))
    c += 1 + len(req)
    t += rtt * 2
    emit(t, server, client, 6, tcp(server, client, 80, sport, s + 1, c, PSH | ACK | FIN, resp), ttl)
    s += 1 + len(resp) + 1
    t += 0.0004
    emit(t, client, server, 6, tcp(client, server, sport, 80, c, s, FIN | ACK))
    t += rtt
    emit(t, server, client, 6, tcp(server, client, 80, sport, s, c + 1, ACK), ttl)
    return t


SHOP_PAGE = b"<html><title>Example Shop</title><h1>Welcome to the shop</h1></html>"


def normal_traffic():
    t = 2.0
    while t < DURATION - 5:
        pc = random.choice(list(PCS))
        if random.random() < 0.6:
            if not FLOOD_START - 3 < t < FLOOD_START + FLOOD_LEN + 3:
                t2 = dns_lookup(t, pc, "shop.example.com", SHOP_IP)
                http_session(t2, pc, SHOP_IP, "shop.example.com", "/", SHOP_PAGE)
        else:
            name = random.choice(["news.example.com", "mail.example.com", "weather.example.org"])
            t2 = dns_lookup(t, pc, name, NAMES[name])
            http_session(t2, pc, NAMES[name], name, "/", b"<html>ok</html>", rtt=0.018, ttl=55)
        t += random.uniform(6, 18)


def beacon():
    """The trojan on PC .23 checks in with its server every 60 seconds."""
    for n in range(10):
        t = 31.0 + 60 * n + random.uniform(-0.3, 0.3)
        t2 = dns_lookup(t, INFECTED, C2_NAME, C2_IP)
        http_session(t2, INFECTED, C2_IP, C2_NAME, f"/check?id=PC23&n={n + 1}",
                     b"status=ok;cmd=sleep;next=60", rtt=0.031, ttl=49)


def syn_flood():
    """Half-open connections: SYN in, SYN-ACK out, the final ACK never comes."""
    n = int(FLOOD_LEN * FLOOD_PPS)
    for i in range(n):
        t = FLOOD_START + i / FLOOD_PPS + random.uniform(0, 0.002)
        sport = random.randint(1024, 65535)
        c = random.getrandbits(32)
        emit(t, ATTACKER, SHOP_IP, 6, tcp(ATTACKER, SHOP_IP, sport, 80, c, 0, SYN, window=1024), ttl=243)
        # The shop's backlog fills up after ~2 s: from then on it stops answering.
        if i < 2 * FLOOD_PPS:
            emit(t + 0.0004, SHOP_IP, ATTACKER, 6,
                 tcp(SHOP_IP, ATTACKER, 80, sport, random.getrandbits(32), c + 1, SYN | ACK, opts=MSS))


def victim_customer():
    """PC .21 tries the shop mid-flood: SYN, retransmits, then success after the flood."""
    client = "10.10.10.21"
    t = dns_lookup(FLOOD_START + 5.0, client, "shop.example.com", SHOP_IP)
    sport = 51234
    c = random.getrandbits(32)
    for delay in (0, 1, 2, 4):               # Windows-style SYN retransmission back-off
        t += delay
        emit(t, client, SHOP_IP, 6, tcp(client, SHOP_IP, sport, 80, c, 0, SYN, opts=MSS))
    # Flood over: the browser tries a fresh connection and it works.
    http_session(FLOOD_START + FLOOD_LEN + 2.5, client, SHOP_IP, "shop.example.com", "/", SHOP_PAGE)


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "office_incident.pcap"
    normal_traffic()
    beacon()
    syn_flood()
    victim_customer()
    frames.sort(key=lambda f: f[0])
    with open(out, "wb") as fh:
        fh.write(struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1))
        for rel, fr in frames:
            ts = START + rel
            fh.write(struct.pack("<IIII", int(ts), int(round((ts % 1) * 1e6)) % 1000000,
                                 len(fr), len(fr)))
            fh.write(fr)
    print(f"Wrote {out}: {len(frames)} frames")


if __name__ == "__main__":
    main()

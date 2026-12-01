// CH10 lab - a YARA rule is a "wanted poster" for files.
// It lists text to look for (strings) and when to raise the alarm (condition).

rule Trojan_Hunter
{
    strings:
        $c2      = "update-check.example.net"     // the attacker's server
        $startup = "CurrentVersion\\Run"          // starts again after every reboot
        $spy     = "keylog" nocase                // records what you type

    condition:
        2 of them                                 // <-- you will change this line
}

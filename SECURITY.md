# Security

Report a vulnerability through GitHub's [private vulnerability reporting](https://github.com/tycoworks/colada/security/advisories/new), not in a public issue. Include the version you're running and how to reproduce the problem. Fixes go into the next release.

Colada has no logins yet, so anyone who can reach the gateway can read every view the app serves. The connector runs any query it's sent, so anyone who can reach that can read everything its database login can. Any website can also read the gateway, through the browser of someone who can reach it. These are known limitations, not vulnerabilities, so run Colada only on a network you trust.

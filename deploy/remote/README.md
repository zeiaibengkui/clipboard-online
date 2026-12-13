# Ubuntu production deployment

This directory contains the Ubuntu-specific pieces for:

- Running Clipboard Online as the unprivileged `clipboard` user.
- Automatically deploying `main` through GitHub Actions.
- Restricting the `deploy` SSH key to one root-owned deployment script.
- Publishing Cockpit on a host-based HTTPS virtual host.

Cockpit is available at:

```text
https://cockpit.8.163.134.107.nip.io/
```

The management account is `ops`. Its generated password is stored only on the
server at `/root/cockpit-ops-password`.

Install the deployment script, systemd unit, sudoers rule, Nginx virtual host,
the Cockpit socket override, and `/etc/cockpit/cockpit.conf` as root. The
generated passwords and private keys are not stored in this repository.

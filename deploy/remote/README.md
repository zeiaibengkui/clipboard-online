# Ubuntu production deployment

This directory contains the Ubuntu-specific pieces for:

- Running Clipboard Online as the unprivileged `clipboard` user.
- Automatically deploying `main` through GitHub Actions.
- Restricting the `deploy` SSH key to one root-owned deployment script.
- Publishing Cockpit under `/cockpit/` on the existing HTTPS virtual host.

Install the deployment script, systemd unit, sudoers rule, Nginx virtual host,
and the Cockpit socket override as root. The generated passwords and private
keys are not stored in this repository.

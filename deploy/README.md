# Arch Linux deployment

This deployment follows the official two-stage Anubis Nginx pattern:

1. Nginx terminates TLS on ports 80 and 443.
2. Nginx forwards HTTPS traffic to Anubis on `127.0.0.1:8923`.
3. Anubis challenges suspicious clients and forwards verified traffic to the
   internal Nginx listener on `127.0.0.1:8080`.
4. The internal listener proxies the app on `127.0.0.1:3000`.

Install the packaged dependencies:

```sh
sudo pacman -S --needed nginx anubis
```

Generated certificate and secrets are intentionally not committed. The current
TLS certificate is self-signed for local-network use. Replace it with a
Let's Encrypt certificate after assigning a public DNS name and forwarding
ports 80 and 443 to this machine.

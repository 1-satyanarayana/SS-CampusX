# Cloudflare CDN & WAF Configuration

1. **SSL/TLS Mode**: Full (strict) with Origin CA certificate installed on the Application Load Balancer.
2. **CDN Caching Rules**:
   - Cache static Vite assets (`/assets/*.js`, `/assets/*.css`, images) with `Cache-Control: public, max-age=31536000, immutable`.
   - Bypass cache (`Cache Level: Bypass`) on `/api/*`, `/health`, `/ready`.
3. **WAF & Rate Limiting Rules**:
   - Enable OWASP Core Ruleset and Cloudflare Managed Ruleset.
   - Rate limit `/api/auth/login` to 20 requests/min per IP to block credential stuffing while allowing NATed college campuses via authenticated session JWTs.
   - Do **not** rate-limit `/api/payments/webhook` for Razorpay webhook IPs; rely on HMAC-SHA256 signature verification.
4. **DDoS Protection**: HTTP/2 + HTTP/3 enabled with Automatic Platform Optimization.

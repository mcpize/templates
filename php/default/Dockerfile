# FrankenPHP: production PHP app server (Caddy), serves public/index.php
# Alpine keeps the image ~250MB instead of ~670MB on Debian. FrankenPHP recommends the
# glibc (Debian) image for heavily threaded workloads, since PHP is slower on musl:
# switch to dunglas/frankenphp:1-php8.4 (and `useradd` below) if you hit that.
FROM dunglas/frankenphp:1-php8.4-alpine

# Install composer (the image already ships unzip to extract package archives)
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

WORKDIR /app

# Copy composer files first for layer caching
COPY composer.json composer.lock* ./

# Install production dependencies
RUN composer install --no-dev --no-autoloader --no-interaction --no-progress --prefer-dist

# Copy source code
COPY . .
RUN composer dump-autoload --no-dev --optimize --no-interaction

# Run as non-root user (port 8080 needs no extra capabilities)
RUN adduser -D -u 1000 appuser \
    && setcap -r /usr/local/bin/frankenphp \
    && chown -R appuser:appuser /config/caddy /data/caddy
USER appuser

# Caddyfile listens on plain HTTP $PORT (TLS is terminated by the MCPize gateway)
ENV PORT=8080
# Code is immutable in the image: scan src/ for MCP attributes once per container
ENV MCP_DISCOVERY_CACHE=1
# MCP_ALLOWED_HOSTS is not set: localhost-only Host check, off on Cloud Run (see server.php)
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD curl -fsS "http://localhost:${PORT}/health" || exit 1

CMD ["frankenphp", "run", "--config", "/app/Caddyfile"]

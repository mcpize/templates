# FrankenPHP: production PHP app server (Caddy), serves public/index.php
FROM dunglas/frankenphp:1-php8.4

# Install composer (unzip is needed to extract package archives)
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
RUN apt-get update \
    && apt-get install -y --no-install-recommends unzip \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy composer files first for layer caching
COPY composer.json composer.lock* ./

# Install production dependencies
RUN composer install --no-dev --no-autoloader --no-interaction --no-progress --prefer-dist

# Copy source code
COPY . .
RUN composer dump-autoload --no-dev --optimize --no-interaction

# Run as non-root user (port 8080 needs no extra capabilities)
RUN useradd --uid 1000 appuser \
    && setcap -r /usr/local/bin/frankenphp \
    && chown -R appuser:appuser /config/caddy /data/caddy
USER appuser

# Caddyfile listens on plain HTTP $PORT (TLS is terminated by the MCPize gateway)
ENV PORT=8080
# Host validation is done by the gateway; see server.php
ENV MCP_ALLOWED_HOSTS=*
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD curl -fsS "http://localhost:${PORT}/health" || exit 1

CMD ["frankenphp", "run", "--config", "/app/Caddyfile"]

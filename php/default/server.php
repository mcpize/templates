<?php

declare(strict_types=1);

require_once __DIR__ . '/vendor/autoload.php';

use Http\Discovery\Psr17Factory;
use Laminas\HttpHandlerRunner\Emitter\SapiEmitter;
use Mcp\Server;
use Mcp\Server\Session\FileSessionStore;
use Mcp\Server\Transport\Http\Middleware\DnsRebindingProtectionMiddleware;
use Mcp\Server\Transport\StdioTransport;
use Mcp\Server\Transport\StreamableHttpTransport;
use Psr\Log\AbstractLogger;
use Symfony\Component\Cache\Adapter\FilesystemAdapter;
use Symfony\Component\Cache\Psr16Cache;

/**
 * MCP Server Entry Point
 *
 * Tools, resources and prompts are discovered from #[Mcp*] attributes in src/.
 *
 * - HTTP (Streamable HTTP on /mcp): served by FrankenPHP in Docker, or locally
 *   with `php -S localhost:8080 -t public` (public/index.php requires this file).
 * - STDIO: `php server.php` - for MCP Inspector and local hosts that spawn a process.
 */

function server_env(string $name, string $default = ''): string
{
    $value = $_SERVER[$name] ?? getenv($name);

    return is_string($value) && $value !== '' ? $value : $default;
}

// PHP rebuilds the server on every HTTP request, so discovery would rescan src/ each time.
// MCP_DISCOVERY_CACHE=1 (set in the Dockerfile; the image's code never changes) caches the
// scan result in the temp dir, so it runs once per container. Left off locally so new
// tools show up without clearing a cache.
$discoveryCache = server_env('MCP_DISCOVERY_CACHE') === '1'
    ? new Psr16Cache(new FilesystemAdapter('mcp-discovery'))
    : null;

$builder = Server::builder()
    ->setServerInfo('my-mcp-server', '1.0.0', 'MCP server created with MCPize')
    ->setDiscovery(__DIR__, ['src'], cache: $discoveryCache);

// Log to stderr - never write to STDOUT, it carries the protocol in STDIO mode.
if (server_env('DEBUG') === '1') {
    $builder->setLogger(new class extends AbstractLogger {
        public function log($level, string|\Stringable $message, array $context = []): void
        {
            file_put_contents('php://stderr', sprintf("[%s] %s\n", strtoupper((string) $level), $message));
        }
    });
}

if (PHP_SAPI === 'cli') {
    exit($builder->build()->run(new StdioTransport()));
}

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);

if ($path === '/health') {
    header('Content-Type: application/json');
    echo json_encode(['status' => 'healthy']);

    return;
}

if ($path !== '/mcp') {
    http_response_code(404);

    return;
}

// PHP keeps no memory between HTTP requests, so handshake-era sessions are
// persisted to files (use Psr16SessionStore with Redis for multiple instances).
$builder->setSession(new FileSessionStore(sys_get_temp_dir() . '/mcp-sessions'));

// DNS rebinding protection only allows localhost by default. MCP_ALLOWED_HOSTS
// takes a comma-separated host list (exact names, no wildcards), or "*" to disable it.
// On Cloud Run (K_SERVICE is set by the platform) it defaults to "*": MCPize deploys
// with --no-allow-unauthenticated and calls the service by its own *.run.app URL, and
// Google's front end routes only that service's hostnames to it, so a rebound
// browser request cannot reach the container. Everywhere else, including a local
// `docker run`, the localhost-only check stays on.
$allowedHosts = server_env('MCP_ALLOWED_HOSTS', server_env('K_SERVICE') !== '' ? '*' : '');
$middleware = match ($allowedHosts) {
    '' => null, // SDK defaults
    '*' => array_values(array_filter(
        StreamableHttpTransport::defaultMiddleware(),
        static fn (object $m): bool => !$m instanceof DnsRebindingProtectionMiddleware,
    )),
    default => array_map(
        static fn (object $m): object => $m instanceof DnsRebindingProtectionMiddleware
            ? new DnsRebindingProtectionMiddleware(array_map('trim', explode(',', $allowedHosts)))
            : $m,
        StreamableHttpTransport::defaultMiddleware(),
    ),
};

$request = (new Psr17Factory())->createServerRequestFromGlobals();
$response = $builder->build()->run(new StreamableHttpTransport($request, middleware: $middleware));

(new SapiEmitter())->emit($response);

# MCP Server Development Guide (PHP)

PHP MCP server built with the official MCP PHP SDK (`mcp/sdk` 0.8). Docs: https://php.sdk.modelcontextprotocol.io/

## Project Structure

```
├── server.php          # Server entry point: Streamable HTTP (/mcp, /health) + STDIO
├── public/
│   └── index.php       # Web front controller (FrankenPHP / php -S), requires server.php
├── src/
│   └── Tools.php       # MCP tools with #[McpTool] attributes
├── tests/              # PHPUnit tests
├── composer.json       # Dependencies
├── mcpize.yaml         # MCPize deployment config
├── Caddyfile           # FrankenPHP config (Docker), listens on $PORT
└── Dockerfile          # Container build
```

## Commands

```bash
composer install        # Install dependencies
composer start          # Run HTTP server on http://localhost:8080/mcp
php server.php          # Run server (stdio)
composer test           # Run tests
```

## Adding Tools

Define tools in `src/` using PHP 8 attributes:

```php
<?php

namespace App;

use Mcp\Capability\Attribute\McpTool;

class Tools
{
    /**
     * Tool description (shown to AI).
     *
     * @param string $input Input parameter
     * @return string Result
     */
    #[McpTool]
    public function myTool(string $input): string
    {
        return "Processed: {$input}";
    }

    // Custom tool name
    #[McpTool(name: 'custom_name')]
    public function anotherTool(int $count = 1): array
    {
        return ['count' => $count];
    }
}
```

**Key points:**
- Use `#[McpTool]` attribute to expose methods
- Parameter types become the input schema; PHPDoc `@param` text becomes parameter descriptions
- Docblock summary becomes the tool description
- Add constraints with `#[Schema(enum: [...], minimum: 1, ...)]` on parameters (`Mcp\Capability\Attribute\Schema`)
- Throw `Mcp\Exception\ToolCallException` for errors the model should see (`isError: true`); other exceptions become generic JSON-RPC errors
- Supports: string, int, float, bool, array return types (arrays are JSON-encoded)

## Adding Resources

```php
use Mcp\Capability\Attribute\McpResource;

class Resources
{
    #[McpResource(uri: 'file://config.json', mimeType: 'application/json')]
    public function getConfig(): string
    {
        return file_get_contents(__DIR__ . '/../config.json');
    }
}
```

## Adding Prompts

```php
use Mcp\Capability\Attribute\McpPrompt;

class Prompts
{
    #[McpPrompt]
    public function reviewCode(string $code): array
    {
        // Prompts must return a list of messages (a plain string is rejected)
        return [
            ['role' => 'user', 'content' => "Please review this code:\n\n```\n{$code}\n```"],
        ];
    }
}
```

## Auto-Discovery

The server automatically discovers all classes with MCP attributes in `src/`:

```php
Server::builder()
    ->setServerInfo('my-mcp-server', '1.0.0')
    ->setDiscovery(__DIR__, ['src'])
    ->build();
```

Discovery requires `symfony/finder` (already in composer.json). In Docker, `MCP_DISCOVERY_CACHE=1` passes a
`Psr16Cache(new FilesystemAdapter('mcp-discovery'))` (`symfony/cache`) as the `cache:` argument, so the scan
runs once per container. Locally it is off, so new tools appear on the next request.

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DEBUG` | `0` | Log SDK debug output to stderr |
| `MCP_ALLOWED_HOSTS` | localhost only (`*` on Cloud Run) | Allowed `Host`/`Origin` hosts (comma-separated, exact names), `*` disables DNS rebinding protection. Off by default on Cloud Run (detected via `K_SERVICE`): MCPize hosting is IAM-only and reached via its own `*.run.app` URL |
| `MCP_DISCOVERY_CACHE` | `0` (`1` in Dockerfile) | `1` caches discovery results (PSR-16, temp dir), so `src/` is scanned once per container instead of per request |

## Testing with Inspector

```bash
# STDIO
npx @modelcontextprotocol/inspector php server.php

# HTTP (after `composer start`)
npx @modelcontextprotocol/inspector http://localhost:8080/mcp

# With debug
npx @modelcontextprotocol/inspector -e DEBUG=1 php server.php
```

## Deployment

```bash
mcpize deploy --yes
```

## Best Practices

1. **Type hints**: Always use strict types for parameters and returns
2. **PHPDoc**: Write clear descriptions - they become tool docs for AI
3. **Validation**: Validate inputs, return clear error messages
4. **Stateless**: PHP keeps no memory between HTTP requests - persist state externally
5. **No STDOUT**: Never `echo`/`var_dump` in handlers - it corrupts the STDIO protocol; log to stderr

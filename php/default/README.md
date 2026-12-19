# Archived PHP template

PHP template support ended on December 19, 2026. This directory is frozen for projects created by older CLI versions. It receives no maintenance or dependency updates. Choose an [active template](../../README.md) for a new project. Existing deployments do not require a change.

[![MCPize](https://mcpize.com/badge/@mcpize/mcpize?type=hosted)](https://mcpize.com)

MCP server built with the [official PHP SDK](https://github.com/modelcontextprotocol/php-sdk).

## Quick Start

```bash
# Install dependencies
composer install

# Run HTTP server (Streamable HTTP on http://localhost:8080/mcp)
composer start            # php -S localhost:8080 -t public

# Or STDIO with MCP Inspector
npx @modelcontextprotocol/inspector php server.php

# Run tests
composer test
```

Endpoints: `POST /mcp` (MCP), `GET /health` (health check). In Docker the app is served by
[FrankenPHP](https://frankenphp.dev).

## Project Structure

```
├── server.php          # Server entry point (HTTP + STDIO)
├── public/
│   └── index.php       # Web front controller (requires server.php)
├── src/
│   └── Tools.php       # MCP tools (auto-discovered)
├── tests/              # PHPUnit tests
├── composer.json       # Dependencies
├── mcpize.yaml         # MCPize deployment config
├── Caddyfile           # FrankenPHP config (Docker), listens on $PORT
└── Dockerfile          # Container build
```

## Adding Tools

Tools are defined using PHP 8 attributes in the `src/` directory:

```php
<?php

namespace App;

use Mcp\Capability\Attribute\McpTool;

class MyTools
{
    /**
     * Description shown to AI models.
     *
     * @param string $param Parameter description
     * @return string Return value description
     */
    #[McpTool]
    public function myTool(string $param): string
    {
        return "Result: {$param}";
    }

    // Custom tool name
    #[McpTool(name: 'custom_name')]
    public function anotherTool(): string
    {
        return "Hello!";
    }

    // Errors the model should see: throw ToolCallException (returns isError: true)
    #[McpTool]
    public function divide(float $a, float $b): float
    {
        return $b != 0 ? $a / $b : throw new \Mcp\Exception\ToolCallException('Division by zero');
    }
}
```

## Adding Resources

Resources provide read-only data to AI models:

```php
use Mcp\Capability\Attribute\McpResource;

class Resources
{
    #[McpResource(uri: 'config://app', mimeType: 'application/json')]
    public function getConfig(): string
    {
        return json_encode(['env' => getenv('APP_ENV') ?: 'dev']);
    }
}
```

## Adding Prompts

Prompts are reusable templates:

```php
use Mcp\Capability\Attribute\McpPrompt;

class Prompts
{
    #[McpPrompt]
    public function codeReview(string $code, string $language = 'php'): array
    {
        // Prompts return a list of messages (a plain string is rejected)
        return [
            ['role' => 'user', 'content' => "Review this {$language} code:\n\n```{$language}\n{$code}\n```"],
        ];
    }
}
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DEBUG` | `0` | Log SDK debug output to stderr |
| `MCP_ALLOWED_HOSTS` | localhost only (`*` on Cloud Run) | DNS rebinding protection: comma-separated allowed hosts (exact names), or `*` to disable. Set it when serving under a public hostname outside MCPize; on MCPize hosting (Cloud Run, IAM-only) the check is off |
| `MCP_DISCOVERY_CACHE` | `0` (`1` in Dockerfile) | `1` caches the `src/` attribute scan in the temp dir (once per container); keep `0` while developing |

## Deployment

```bash
mcpize deploy --yes
```

## Learn More

- [MCP PHP SDK](https://github.com/modelcontextprotocol/php-sdk) ([docs](https://php.sdk.modelcontextprotocol.io/))
- [MCPize Documentation](https://mcpize.com/docs)
- [Model Context Protocol](https://modelcontextprotocol.io/)

<?php

declare(strict_types=1);

namespace App;

use Mcp\Capability\Attribute\McpTool;
use Mcp\Capability\Attribute\Schema;
use Mcp\Exception\ToolCallException;

/**
 * Example MCP Tools
 *
 * Tools are functions that can be called by AI models.
 * Use the #[McpTool] attribute to expose methods as MCP tools.
 */
class Tools
{
    /**
     * Says hello to someone.
     *
     * @param string $name The name to greet
     * @return string A friendly greeting
     */
    #[McpTool]
    public function hello(string $name = 'World'): string
    {
        return "Hello, {$name}!";
    }

    /**
     * Echoes back the input message.
     *
     * @param string $message The message to echo
     * @return string The same message
     */
    #[McpTool]
    public function echo(string $message): string
    {
        return $message;
    }

    /**
     * Adds two numbers together.
     *
     * @param int $a The first number
     * @param int $b The second number
     * @return int The sum of a and b
     */
    #[McpTool(name: 'add')]
    public function add(int $a, int $b): int
    {
        return $a + $b;
    }

    /**
     * Performs a calculation with two numbers.
     *
     * @param float $a The first number
     * @param float $b The second number
     * @param string $operation The operation to perform
     * @return float The result
     */
    #[McpTool]
    public function calculate(
        float $a,
        float $b,
        #[Schema(enum: ['add', 'subtract', 'multiply', 'divide'])]
        string $operation = 'add',
    ): float {
        return match ($operation) {
            'add' => $a + $b,
            'subtract' => $a - $b,
            'multiply' => $a * $b,
            // ToolCallException is returned to the model as an isError result
            'divide' => $b != 0 ? $a / $b : throw new ToolCallException('Division by zero'),
            default => throw new ToolCallException("Unknown operation '{$operation}'"),
        };
    }
}

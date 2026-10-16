<?php

declare(strict_types=1);

namespace App\Tests;

use App\Tools;
use Mcp\Exception\ToolCallException;
use PHPUnit\Framework\TestCase;

final class ToolsTest extends TestCase
{
    private Tools $tools;

    protected function setUp(): void
    {
        $this->tools = new Tools();
    }

    public function testHello(): void
    {
        $this->assertSame('Hello, World!', $this->tools->hello());
        $this->assertSame('Hello, MCP!', $this->tools->hello('MCP'));
    }

    public function testEcho(): void
    {
        $this->assertSame('ping', $this->tools->echo('ping'));
    }

    public function testAdd(): void
    {
        $this->assertSame(5, $this->tools->add(2, 3));
    }

    public function testCalculate(): void
    {
        $this->assertSame(6.0, $this->tools->calculate(2, 3, 'multiply'));
    }

    public function testDivisionByZeroIsToolError(): void
    {
        $this->expectException(ToolCallException::class);
        $this->tools->calculate(1, 0, 'divide');
    }
}

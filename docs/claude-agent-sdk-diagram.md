# Claude Agent SDK - Agent Loop 核心架构

> 将 Claude Code 的 Agent Harness 开放给所有开发者

```mermaid
sequenceDiagram
    autonumber
    participant App as 👤 开发者应用
    participant SDK as 🔄 Agent SDK
    participant Hook as 🛡️ Hooks
    participant Tool as 🔧 工具层
    participant Sys as 💻 系统资源
    participant MCP as 🔌 MCP服务器

    %% ==================== 初始化 ====================
    rect rgb(232, 245, 233)
        Note over App,Hook: 初始化 Agent
        App->>SDK: claude.agent(model, tools, hooks)
        SDK->>Hook: 注册 PreToolUse / PostToolUse
        Hook-->>SDK: ✓ Hooks 就绪
    end

    %% ==================== Agent Loop ====================
    rect rgb(255, 248, 225)
        Note over App,MCP: Agent Loop - 自主循环直到任务完成
        App->>SDK: agent("分析代码并生成报告")

        loop 直到任务完成
            %% --- 阶段1: 收集上下文 ---
            rect rgb(227, 242, 253)
                Note over SDK,Sys: ① 收集上下文 (Gather Context)
                SDK->>Hook: PreToolUse 验证
                Hook-->>SDK: ✓ 允许
                SDK->>Tool: Glob("**/*.ts")
                Tool->>Sys: 匹配文件
                Sys-->>Tool: 文件列表
                Tool-->>SDK: 结果

                SDK->>Hook: PreToolUse 验证
                Hook-->>SDK: ✓ 允许
                SDK->>Tool: Read("src/index.ts")
                Tool->>Sys: 读取文件
                Sys-->>Tool: 文件内容
                Tool-->>SDK: 结果

                SDK->>Hook: PreToolUse 验证
                Hook-->>SDK: ✓ 允许
                SDK->>Tool: WebSearch("best practices")
                Tool-->>SDK: 搜索结果

                SDK->>Hook: PostToolUse 审计
            end

            %% --- 阶段2: 执行动作 ---
            rect rgb(255, 243, 224)
                Note over SDK,MCP: ② 执行动作 (Take Action)
                SDK->>Hook: PreToolUse 验证
                Hook-->>SDK: ✓ 允许
                SDK->>Tool: Bash("npm install")
                Tool->>Sys: 执行命令
                Sys-->>Tool: 命令输出
                Tool-->>SDK: 结果

                SDK->>Hook: PreToolUse 验证
                Hook-->>SDK: ✓ 允许
                SDK->>Tool: Edit("src/index.ts")
                Tool->>Sys: 修改文件
                Sys-->>Tool: 写入成功
                Tool-->>SDK: 结果

                SDK->>Hook: PreToolUse 验证
                Hook-->>SDK: ✓ 允许
                SDK->>Tool: Task("子代理分析")
                Tool-->>SDK: 子代理结果

                SDK->>Hook: PreToolUse 验证
                Hook-->>SDK: ✓ 允许
                SDK->>MCP: mcp__slack__send()
                MCP-->>SDK: API 响应

                SDK->>Hook: PostToolUse 审计
            end

            %% --- 阶段3: 验证结果 ---
            rect rgb(243, 229, 245)
                Note over SDK,Sys: ③ 验证结果 (Verify Work)
                SDK->>Hook: PreToolUse 验证
                Hook-->>SDK: ✓ 允许
                SDK->>Tool: Bash("npm test")
                Tool->>Sys: 运行测试
                Sys-->>Tool: 测试结果
                Tool-->>SDK: 结果

                SDK->>Hook: PreToolUse 验证
                Hook-->>SDK: ✓ 允许
                SDK->>Tool: Read("检查输出文件")
                Tool->>Sys: 读取文件
                Sys-->>Tool: 文件内容
                Tool-->>SDK: 结果

                SDK->>Hook: PostToolUse 审计
                SDK->>SDK: 判断: 任务完成?
            end
        end
    end

    %% ==================== 返回结果 ====================
    rect rgb(232, 234, 246)
        Note over App,SDK: 返回结果
        SDK-->>App: yield TurnResult(message, tool_results)
    end

    %% ==================== 应用场景说明 ====================
    Note over App,MCP: 🎯 应用场景: 金融代理 | 个人助手 | 客户支持 | 数据分析 | 内容创作 | 笔记管理
```

## 核心概念说明

| 阶段 | 核心工具 | 能力说明 |
|------|----------|----------|
| **① 收集上下文** | Glob, Grep, Read, WebSearch, WebFetch | 理解代码结构、搜索文件内容、检索网络信息 |
| **② 执行动作** | Bash, Write, Edit, Task, MCP | 执行命令、修改文件、调度子代理、调用外部服务 |
| **③ 验证结果** | Bash (测试), Read (检查) | 运行测试、验证输出、确认任务完成 |

## SDK 定位

**Claude Agent SDK** 将 Claude Code 的 Agent Harness 开放给所有开发者，使其能够：

- 🖥️ **终端访问**: 执行任意 shell 命令
- 📁 **文件系统**: 完整的读写编辑能力
- 🌐 **网络检索**: 深度研究和信息获取
- 🔗 **外部集成**: 通过 MCP 连接数据库、API、消息系统
- 🛡️ **安全控制**: Hooks 机制实现细粒度权限管理

**不仅限于编程** - 同样适用于金融代理、个人助手、客户支持、内容创作等场景。

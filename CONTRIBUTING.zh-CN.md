# AgentStudio 贡献指南

感谢您有兴趣为 AgentStudio 做出贡献！本指南将帮助您了解贡献流程。

## 前置要求

在开始之前，请确保已安装以下工具：

- **Node.js** 20.0.0 或更高版本
- **pnpm** 10.18.1 或更高版本
- **Git**

## 开始贡献

### 1. Fork 仓库

1. 访问 [okguitar/agentstudio](https://github.com/okguitar/agentstudio)
2. 点击右上角的 "Fork" 按钮
3. 这会在您的 GitHub 账户下创建一个副本

### 2. Clone 到本地

```bash
git clone https://github.com/您的用户名/agentstudio.git
cd agentstudio
```

### 3. 设置 upstream 远程仓库

```bash
git remote add upstream https://github.com/okguitar/agentstudio.git
git fetch upstream
```

这样您就可以将 fork 与原始仓库保持同步。

## 开发环境配置

### 1. 安装依赖

```bash
pnpm install
```

### 2. 配置环境变量

创建后端 `.env` 文件：

```bash
cp backend/.env.example backend/.env
```

编辑 `backend/.env` 并添加您的 API 密钥：

```env
ANTHROPIC_API_KEY=your_key_here
# 或者
OPENAI_API_KEY=your_key_here

PORT=4936
NODE_ENV=development
```

### 3. 启动开发服务器

```bash
pnpm run dev
```

这将同时启动前端（端口 3000）和后端（端口 4936）。

## 进行修改

### 1. 创建分支

始终为您的修改创建新分支：

```bash
git checkout -b <分支名>
```

### 2. 分支命名规范

使用带前缀的描述性分支名：

- `feat/` - 新功能（例如：`feat/add-dark-mode`）
- `fix/` - Bug 修复（例如：`fix/session-cleanup`）
- `docs/` - 文档更新（例如：`docs/update-readme`）
- `refactor/` - 代码重构（例如：`refactor/agent-service`）
- `test/` - 测试添加（例如：`test/add-api-tests`）

### 3. 编写代码

- 遵循现有的代码风格
- 保持修改集中且精简
- 修改共享类型时，同步更新前端和后端的类型定义

## 测试

在提交修改之前，请运行以下检查：

### 运行测试

```bash
# 前端测试
cd frontend && pnpm test

# 后端测试
cd backend && pnpm test
```

### 运行 Linter

```bash
pnpm run lint
```

### 运行类型检查

```bash
pnpm run type-check
```

## 提交规范

我们使用 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/) 规范。

### 提交信息格式

```
<类型>: <描述>

[可选的正文]

[可选的脚注]
```

### 提交类型

| 类型 | 描述 |
|------|------|
| `feat` | 新功能 |
| `fix` | Bug 修复 |
| `docs` | 文档更改 |
| `style` | 代码样式更改（格式化等） |
| `refactor` | 代码重构 |
| `test` | 添加或更新测试 |
| `chore` | 维护任务 |

### 示例

```bash
git commit -m "feat: 添加用户认证功能"
git commit -m "fix: 修复会话超时问题"
git commit -m "docs: 更新 API 文档"
git commit -m "refactor: 简化 agent 配置逻辑"
```

**注意**：提交信息中不要包含 Co-Authored-By 标签或签名。

## 创建 Pull Request

### 1. 推送分支

```bash
git push origin <分支名>
```

### 2. 创建 PR

1. 在 GitHub 上访问您的 fork
2. 点击 "Compare & pull request"
3. 选择 `okguitar/agentstudio` 作为目标仓库
4. 填写 PR 描述

### 3. PR 描述模板

```markdown
## 概述

简要描述本次修改。

## 修改内容

- 修改 1
- 修改 2
- 修改 3

## 测试清单

- [ ] 测试通过 (`pnpm run test`)
- [ ] Linter 检查通过 (`pnpm run lint`)
- [ ] 类型检查通过 (`pnpm run type-check`)

## 相关 Issue

修复 #123
```

## 代码审查

### 回应反馈

- 处理所有审查意见
- 在新的提交中进行修改
- 回复评论并解释您的修改

### 更新 PR

```bash
# 进行修改
git add .
git commit -m "fix: 根据审查意见进行修改"
git push origin <分支名>
```

### 与上游同步

如果主分支有更新：

```bash
git fetch upstream
git rebase upstream/main
git push origin <分支名> --force-with-lease
```

## 获取帮助

- **Issues**: [GitHub Issues](https://github.com/okguitar/agentstudio/issues)
- **讨论**: [GitHub Discussions](https://github.com/okguitar/agentstudio/discussions)

## 许可证

向 AgentStudio 贡献代码，即表示您同意您的贡献将按照 [GPL-3.0 许可证](LICENSE) 进行授权。

---

感谢您为 AgentStudio 做出贡献！

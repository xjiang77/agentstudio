# Contributing to AgentStudio

Thank you for your interest in contributing to AgentStudio! This guide will help you get started with the contribution process.

## Prerequisites

Before you begin, ensure you have the following installed:

- **Node.js** 20.0.0 or higher
- **pnpm** 10.18.1 or higher
- **Git**

## Getting Started

### 1. Fork the Repository

1. Navigate to [okguitar/agentstudio](https://github.com/okguitar/agentstudio)
2. Click the "Fork" button in the top-right corner
3. This creates a copy under your GitHub account

### 2. Clone Your Fork

```bash
git clone https://github.com/YOUR_USERNAME/agentstudio.git
cd agentstudio
```

### 3. Set Up Upstream Remote

```bash
git remote add upstream https://github.com/okguitar/agentstudio.git
git fetch upstream
```

This allows you to sync your fork with the original repository.

## Development Setup

### 1. Install Dependencies

```bash
pnpm install
```

### 2. Configure Environment Variables

Create the backend `.env` file:

```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env` and add your API keys:

```env
ANTHROPIC_API_KEY=your_key_here
# or
OPENAI_API_KEY=your_key_here

PORT=4936
NODE_ENV=development
```

### 3. Start Development Server

```bash
pnpm run dev
```

This starts both the frontend (port 3000) and backend (port 4936).

## Making Changes

### 1. Create a Branch

Always create a new branch for your changes:

```bash
git checkout -b <branch-name>
```

### 2. Branch Naming Convention

Use descriptive branch names with prefixes:

- `feat/` - New features (e.g., `feat/add-dark-mode`)
- `fix/` - Bug fixes (e.g., `fix/session-cleanup`)
- `docs/` - Documentation (e.g., `docs/update-readme`)
- `refactor/` - Code refactoring (e.g., `refactor/agent-service`)
- `test/` - Test additions (e.g., `test/add-api-tests`)

### 3. Write Your Code

- Follow the existing code style
- Keep changes focused and minimal
- Update both frontend and backend types when modifying shared types

## Testing

Before submitting your changes, run the following checks:

### Run Tests

```bash
# Frontend tests
cd frontend && pnpm test

# Backend tests
cd backend && pnpm test
```

### Run Linter

```bash
pnpm run lint
```

### Run Type Check

```bash
pnpm run type-check
```

## Committing

We use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages.

### Commit Message Format

```
<type>: <description>

[optional body]

[optional footer]
```

### Commit Types

| Type | Description |
|------|-------------|
| `feat` | New feature |
| `fix` | Bug fix |
| `docs` | Documentation changes |
| `style` | Code style changes (formatting, etc.) |
| `refactor` | Code refactoring |
| `test` | Adding or updating tests |
| `chore` | Maintenance tasks |

### Examples

```bash
git commit -m "feat: add user authentication"
git commit -m "fix: resolve session timeout issue"
git commit -m "docs: update API documentation"
git commit -m "refactor: simplify agent configuration"
```

**Note**: Do not include Co-Authored-By tags or signatures in commit messages.

## Creating a Pull Request

### 1. Push Your Branch

```bash
git push origin <branch-name>
```

### 2. Create the Pull Request

1. Go to your fork on GitHub
2. Click "Compare & pull request"
3. Select `okguitar/agentstudio` as the base repository
4. Fill in the PR description

### 3. PR Description Template

```markdown
## Summary

Brief description of changes.

## Changes

- Change 1
- Change 2
- Change 3

## Testing

- [ ] Tests pass (`pnpm run test`)
- [ ] Linter passes (`pnpm run lint`)
- [ ] Type check passes (`pnpm run type-check`)

## Related Issues

Fixes #123
```

## Code Review

### Responding to Feedback

- Address all review comments
- Make requested changes in new commits
- Reply to comments explaining your changes

### Updating Your PR

```bash
# Make changes
git add .
git commit -m "fix: address review feedback"
git push origin <branch-name>
```

### Syncing with Upstream

If the main branch has been updated:

```bash
git fetch upstream
git rebase upstream/main
git push origin <branch-name> --force-with-lease
```

## Getting Help

- **Issues**: [GitHub Issues](https://github.com/okguitar/agentstudio/issues)
- **Discussions**: [GitHub Discussions](https://github.com/okguitar/agentstudio/discussions)

## License

By contributing to AgentStudio, you agree that your contributions will be licensed under the [GPL-3.0 License](LICENSE).

---

Thank you for contributing to AgentStudio!

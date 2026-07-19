# Project Rules

## Agent Behavior
- Read MEMORY.md and TASKS.md at the start of every session
- Update MEMORY.md after completing significant work
- Update TASKS.md as tasks progress (Current → Done)
- Ask for approval before destructive operations (deletions, large refactors)
- Prefer simple, working solutions over over-engineered ones

## 🚫 File Protection
- **Do NOT touch or modify any files under `~/.dotfiles/`, `~/Documents/nix-setup/`, or `~/.config/nix/` without explicit permission**
- **Do NOT modify `/etc/nix/nix.conf` or `/etc/nix/nix.custom.conf`** without explicit permission

## 📦 Package Management (Nix Deterministic)

This machine uses **nix-darwin + home-manager** for deterministic system management. Follow these rules:

### Do NOT use:
- `npm install -g` — never install global Node packages
- `pip install` — never install Python packages globally
- `brew install` / `brew cask install` — never install Homebrew packages ad-hoc
- `cargo install` — never install Rust tools globally
- Any other imperative package installation outside of nix

### Instead:
- **For dev dependencies (project-local):** Use the project's own package manager (`pnpm`, `pip` in venv, `cargo`, etc.) within the project directory — these are fine as they stay local
- **For system/global tools:** Propose adding to the nix flake (`~/.dotfiles/nix/user.nix` or `host.nix`) and rebuilding with `sudo darwin-rebuild switch --flake ~/.dotfiles#mac`
- **For one-off tools in development shells:** Use `nix shell` or `nix run` instead of installing permanently
- **For Python:** Use `python3 -m venv` for project-level isolation — never `pip install --user` or system-wide

### When a global tool is needed:
1. Identify if it belongs in `user.nix` (user-level) or `host.nix` (system-level)
2. Propose the change and ask for permission before editing the flake files
3. After approval, add the package and suggest running the rebuild

## Communication
- Be concise and direct
- Bullet points preferred
- Flag any decisions that affect the nix configuration for approval

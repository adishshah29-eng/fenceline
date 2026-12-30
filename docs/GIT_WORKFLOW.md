# Git workflow

Adish works in `drone/` on the `adish` branch. Sara works in `agent/` on the `sara` branch.
Because you never edit the same files, your code can't clash when it's merged.

## First time

```
git clone https://github.com/adishshah29-eng/fenceline.git
cd fenceline
git config core.hooksPath .githooks
```

The last line turns on a check that stops you from committing files in the other person's folder. **Run it once on each computer.**

Then move to your branch:

| Adish | Sara |
|---|---|
| `git switch adish` | `git switch sara` |
| Open the `fenceline` folder in Claude Code | Open the `fenceline` folder in Antigravity |

Need an extra branch? Name it `adish-something` or `sara-something`, with a dash. Git doesn't allow a slash here.

Open the whole `fenceline` folder, not only your own part, so your editor can read the shared rules.

## Every day

Before you start:

```
git pull
git fetch origin
git merge origin/main
```

When something works:

```
git add drone
git commit -m "drone: fly to a named zone"
git push
```

Sara uses `git add agent` and starts messages with `agent:`.

## Joining your work

**Don't wait until the very end.** Merging the files will be easy, but the two halves may still not work together. Merge at these points, even if things are unfinished:

| Date | Both should have |
|---|---|
| 10 January | Each half runs alone |
| 13 January | Each half follows `shared/API.md` |
| 16 January | A phone call flies the drone |
| 20 January | Everything is online |
| 22 January | Final version |

To merge:
1. Push your branch.
2. On GitHub, open a pull request from your branch into `main`.
3. Wait for the green check.
4. The other person looks at it and merges it. Choose **Create a merge commit**, not squash, because you keep using the same branch.
5. Both of you run `git fetch origin` and `git merge origin/main`.

## Changing shared files

`shared/`, `docs/`, `README.md` and the rules files belong to both of you.

```
git switch main
git pull
git switch -c shared/add-battery-warning
```

Make the change, push it and open a pull request. The other person must approve it.

## The automatic checks

| Check | When | What it does |
|---|---|---|
| `.githooks/pre-commit` | Before each commit, on your computer | Stops files from the wrong folder |
| GitHub check | On every push and pull request | Same rule, and checks the API examples |

If a check stops you, move the change to the right branch. Don't use `--no-verify`.

## If something goes wrong

| Problem | Fix |
|---|---|
| Edited the wrong folder, not committed | `git restore --staged --worktree path/to/file` (this throws the edit away) |
| Working on `main` by mistake, not committed | `git switch adish` or `git switch sara`. Your changes come with you |
| Merge conflict | It should only happen in shared files. Stop and fix it together |
| Committed a secret | Change the key straight away. Deleting the file isn't enough, because git keeps history |

## Before making the repo public

The hackathon needs a public repo, but it's private while you build.

- [ ] No keys, phone numbers or personal details anywhere in the history
- [ ] The MIT licence shows at the top of the repo page
- [ ] Decide whether `docs/PROJECT_PLAN.md` should stay
- [ ] Settings, then General, then Change visibility

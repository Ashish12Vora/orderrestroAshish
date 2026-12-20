# Branches and per-branch menus

- A new install has **one branch**. The branch switcher (top of the sidebar) lists the branches you can see:
  owners and administrators see all of them, other roles only the branches they are assigned to.
- **Creating a second branch from the app is not available yet.** The API can list branches but has no
  create call, and there is no "Add branch" screen. This is a known gap, tracked from the December 2026
  partner test feedback. If you need a second branch for a demonstration today, ask the maintainers to add it
  to the database for you.
- **Menus are per branch already.** Categories, items, prices, modifiers and tables all belong to one
  branch, so two branches can carry different items and different prices; changing one branch's menu does not
  touch the other. What is missing is a *copy menu from another branch* tool and a single list where one item
  is switched on or off per location. Both are on the list; neither exists yet.

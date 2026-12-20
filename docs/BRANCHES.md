# Branches and per-branch menus

- A new install has **one branch**. The branch switcher (top of the sidebar) lists the branches you can see:
  owners and administrators see all of them, other roles only the branches they are assigned to.
- **Add a branch:** open the branch switcher and choose **Add branch** (needs the *Manage Settings* permission).
  Give it a name and optional address. It starts empty with the same country and tax setup as the branch you
  were on, you are given access to it, and the app switches to it. Tables, stock and other staff's access are set
  up per branch afterwards (Team → assign branches).
- **Copy the menu (optional):** tick *Copy the menu from …* to start the new branch with the same categories and
  plain items and prices. **Not copied:** combos and items sold by weight (the dialog tells you how many were left
  out), modifiers, kitchen stations, courses, recipes and stock links, because those point at records that belong to
  the source branch. Set them up in the new branch.
- **Menus are per branch.** Categories, items, prices, modifiers and tables belong to one branch, so two branches can
  carry different items, prices and ingredients, and changing one never touches the other. A single list that switches
  one item on or off for every location at once does not exist yet.
- API: `POST /api/v1/branches` with `{ name, address?, phone?, copyFromBranchId?, copyMenu? }` (permission `settings.manage`).

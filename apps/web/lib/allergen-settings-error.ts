type SettingsIssue = { code: string; path: PropertyKey[]; message?: string };

// Library-generated prose (including regular expressions) is not a translation key.
export function allergenSettingsErrorKey(issue?: SettingsIssue): string {
  if (issue?.code === "custom" && [
    "Select at least one allergen before enabling declarations",
    "Allergen codes must be unique",
  ].includes(issue.message ?? "")) return issue.message!;
  if (issue?.path[0] === "catalog") {
    if (issue.path[2] === "code") return "Use a lowercase code starting with a letter (up to 64 letters, numbers, hyphens or underscores).";
    if (issue.path[2] === "name") return "Enter an allergen name between 1 and 120 characters.";
    if (issue.code === "too_big") return "Track no more than 100 allergens.";
  }
  if (issue?.path[0] === "reference") return "Keep the list source within 2,000 characters.";
  return "Check the allergen list and source before saving.";
}

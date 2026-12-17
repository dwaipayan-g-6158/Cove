/** The drawer's editable fields, as text. */
export type DialForm = { title: string; url: string; description: string; notes: string; tags: string; category: string; contentType: string; groupId: string };

type FormSource = {
  title: string; url: string; description: string | null; notes: string | null; tags: string[]; category: string | null; contentType: string | null; groupId: string | null;
};

export function formOf(d: FormSource): DialForm {
  return {
    title: d.title, url: d.url, description: d.description ?? "", notes: d.notes ?? "", tags: d.tags.join(", "),
    category: d.category ?? "", contentType: d.contentType ?? "", groupId: d.groupId ? String(d.groupId) : "none",
  };
}

/**
 * The link changed on the server while the drawer was open (a Refresh finished, or the page's details arrived). `base` is the form as it was
 * filled from the link before the change. A field still equal to its base is untouched by the person, so it takes the server's new value; a field
 * they have typed in stays as they left it. Returns `form` itself when nothing needs to change.
 */
export function adoptServerChanges(form: DialForm, base: DialForm, next: DialForm): DialForm {
  let out = form;
  for (const key of Object.keys(form) as (keyof DialForm)[]) {
    if (form[key] === base[key] && next[key] !== form[key]) out = { ...out, [key]: next[key] };
  }
  return out;
}

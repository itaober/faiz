export const normalizePostTag = (tag: string) => tag.trim().replace(/\s+/g, '-');

const tagKey = (tag: string) => normalizePostTag(tag).toLowerCase();

function tagNames(tags: string[]) {
  const names = new Map<string, string>();
  for (const name of tags) {
    const key = tagKey(name);
    if (key && !names.has(key)) names.set(key, name);
  }
  return names;
}

export function addPostTags(value: string[], options: string[], text: string) {
  const selected = new Set(value.map(tagKey));
  const known = tagNames(options);
  const added: string[] = [];
  for (const name of text.split(/[,，]/)) {
    const key = tagKey(name);
    if (!key || selected.has(key)) continue;
    selected.add(key);
    added.push(known.get(key) ?? normalizePostTag(name));
  }
  return added.length ? [...value, ...added] : value;
}

export interface ITagChoice {
  name: string;
  selected: boolean;
  create?: boolean;
}

export function defaultPostTagChoice([first, second]: ITagChoice[]) {
  if (second && !second.create) return;
  return first?.selected ? second : first;
}

export function togglePostTag(value: string[], choice: ITagChoice) {
  if (!choice.selected) return [...value, choice.name];
  const key = tagKey(choice.name);
  return value.filter(name => tagKey(name) !== key);
}

export function postTagChoices(value: string[], options: string[], query: string): ITagChoice[] {
  const selected = tagNames(value);
  const known = tagNames([...value, ...options]);
  const term = tagKey(query);
  const choices: ITagChoice[] = [];
  for (const [key, name] of known) {
    if (key.includes(term)) choices.push({ name, selected: selected.has(key) });
  }
  choices.sort((a, b) => Number(b.selected) - Number(a.selected) || a.name.localeCompare(b.name));
  if (term && !known.has(term)) {
    choices.push({ name: normalizePostTag(query), selected: false, create: true });
  }
  return choices;
}

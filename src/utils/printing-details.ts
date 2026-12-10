/**
 * Printing details as upstream 1.66.0 stores them (Git-Romer/pokecollector
 * #519, #520).
 *
 * A custom detail ("Stamped") is its own name. A holo effect is an id,
 * `@holo/cosmos`, shown as a label, "Holo · Cosmos". Upstream reads any
 * name it is sent as a custom detail, so a label sent back would replace the
 * effect with a custom tag that merely looks like it. Everything the app
 * sends is therefore the id (`value`, or `name` from a server before 1.66.0,
 * which has no `value`), and everything it shows is the label.
 */

/** Upstream's reserved namespace for effect-mapped details. */
export const EFFECT_PREFIX = '@holo/';

/** What the app knows about one detail: the id it sends and the label it shows. */
export interface DetailTag {
  name: string;
  value?: string | null;
}

/** The id to send back for a tag: `value` since 1.66.0, else its name. */
export function detailValue(tag: DetailTag): string {
  return tag.value ?? tag.name;
}

/** Whether a sent value is a holo effect rather than a custom detail. */
export function isEffect(value: string): boolean {
  return value.startsWith(EFFECT_PREFIX);
}

/** Two values are the same detail: effects exactly, custom names whatever their case. */
export function sameDetail(a: string, b: string): boolean {
  if (isEffect(a) || isEffect(b)) return a === b;
  return a.toLowerCase() === b.toLowerCase();
}

/** Labels by value, from every source the caller has; later sources win. */
export function detailLabels(
  ...sources: (readonly DetailTag[] | undefined)[]
): Map<string, string> {
  const labels = new Map<string, string>();
  for (const tags of sources) for (const tag of tags ?? []) labels.set(detailValue(tag), tag.name);
  return labels;
}

/** The label of a value; a custom name is its own label. */
export function detailLabel(value: string, labels: ReadonlyMap<string, string>): string {
  return labels.get(value) ?? value;
}

/**
 * Turns one detail on or off. A copy has at most one holo effect (upstream
 * refuses two with a 422), so turning one on turns any other off.
 */
export function toggleDetail(values: readonly string[], value: string): string[] {
  if (values.some((v) => sameDetail(v, value))) return values.filter((v) => !sameDetail(v, value));
  const kept = isEffect(value) ? values.filter((v) => !isEffect(v)) : values;
  return [...kept, value];
}

/** The values without their holo effects. */
export function withoutEffects(values: readonly string[]): string[] {
  return values.filter((v) => !isEffect(v));
}

/**
 * The card a copy's effects are offered for: upstream checks an effect
 * against the card, its language and its finish, and has effects only for
 * English and German Holo and Reverse Holo cards.
 */
export interface EffectIdentity {
  cardId: string;
  lang: string;
  variant: string;
}

/** The catalogue language of a card: its `lang`, else the suffix of its id (`sv1-025_en`). */
export function cardLang(card: { id: string; lang?: string | null }): string {
  if (card.lang) return card.lang;
  const at = card.id.lastIndexOf('_');
  return at > 0 ? card.id.slice(at + 1) : 'en';
}

/** Whether upstream can have effects for this identity, so asking is worth a request. */
export function mayHaveEffects(identity: EffectIdentity): boolean {
  return (
    (identity.variant === 'Holo' || identity.variant === 'Reverse Holo') &&
    (identity.lang === 'en' || identity.lang === 'de')
  );
}

export function sameIdentity(a: EffectIdentity, b: EffectIdentity): boolean {
  return a.cardId === b.cardId && a.lang === b.lang && a.variant === b.variant;
}

/** A name typed for a new custom detail, or null when upstream would refuse it. */
export function newDetailName(text: string | undefined): string | null {
  const name = text?.trim().slice(0, 80);
  // Upstream reserves the prefix, and answers 422 for an id it does not know.
  if (!name || isEffect(name)) return null;
  return name;
}

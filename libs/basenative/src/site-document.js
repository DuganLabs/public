// The external authoring profile is deliberately narrower than a trusted
// runtime manifest. The same closed schema drives validation and JSON export.
import { COMPOSITE_REGISTRY, PAGE_TEMPLATES } from "./builder.js";

const text = (maxLength, pattern = "^[^<>\\u0000-\\u001f]+$") => ({
  type: "string",
  minLength: 1,
  maxLength,
  pattern,
});
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  additionalProperties: false,
  properties,
  required,
});
const array = (items, maxItems) => ({
  type: "array",
  minItems: 1,
  maxItems,
  items,
});
const slots = {
  hero: object({ headline: text(120), subheadline: text(360) }),
  "points-grid": object({
    items: array(object({ title: text(80), body: text(300) }), 3),
  }),
  "lead-capture-form": object({
    submitLabel: text(60),
    module: { const: "intake" },
  }),
};
const section = (type) => {
  if (!Object.hasOwn(COMPOSITE_REGISTRY, type))
    throw new Error("Unregistered section");
  return object({ type: { const: type }, props: slots[type] });
};
const template = PAGE_TEMPLATES.find((id) => id === "LandingPage");
export const siteDocumentSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  ...object({
    schemaVersion: { const: 1 },
    template: { const: template },
    lang: text(15, "^[a-z]{2,3}(-[A-Z]{2})?$"),
    title: text(120),
    description: text(160),
    sections: array({ oneOf: Object.keys(slots).map(section) }, 3),
  }),
};

function inspect(schema, value, path, errors) {
  const fail = (message) => errors.push(path + " " + message);
  if (schema.oneOf) {
    const choice = schema.oneOf.find(
      (item) => item.properties.type.const === value?.type,
    );
    if (!choice) return fail("requires a supported section type");
    return inspect(choice, value, path, errors);
  }
  if ("const" in schema) {
    if (value !== schema.const) fail("must equal " + schema.const);
  } else if (schema.type === "string") {
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.length > schema.maxLength ||
      !new RegExp(schema.pattern, "u").test(value) ||
      /\p{Bidi_Control}/u.test(value)
    )
      fail("requires plain text in the specified format");
  } else if (schema.type === "array") {
    if (
      !Array.isArray(value) ||
      value.length < schema.minItems ||
      value.length > schema.maxItems
    )
      return fail("has the wrong number of items");
    value.forEach((item, i) =>
      inspect(schema.items, item, path + "[" + i + "]", errors),
    );
  } else {
    if (
      !value ||
      typeof value !== "object" ||
      Object.getPrototypeOf(value) !== Object.prototype
    )
      return fail("requires an object");
    for (const key of Object.keys(value))
      if (!Object.hasOwn(schema.properties, key))
        errors.push(path + "." + key.slice(0, 64) + " is unsupported");
    for (const [key, prop] of Object.entries(schema.properties))
      inspect(prop, value[key], path + "." + key, errors);
  }
}

export function validateSiteDocument(value) {
  const errors = [];
  inspect(siteDocumentSchema, value, "$", errors);
  if (!errors.length) {
    const types = value.sections.map((item) => item.type);
    if (types[0] !== "hero" || new Set(types).size !== types.length)
      errors.push(
        "$.sections must begin with a hero and use each section once",
      );
  }
  return { valid: errors.length === 0, errors };
}

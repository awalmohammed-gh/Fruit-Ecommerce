/**
 * Exact lookups on fields that are not always filled in.
 *
 * Purpose: some unique fields are empty on many records (an order that travels alone has no trip, an old product may
 * have no slug), so their index only holds the records where the field is filled in (partialFilterExpression with $type
 * in the models). MongoDB uses such an index only when the question itself says the field is filled in. Without that,
 * { slug: 'rice' } goes through the products one by one until it finds it; with it, only that product is read. These two add it. The answer is the same either way.
 * Module: database. Used wherever a model's index has partialFilterExpression: { field: { $type: ... } } and the lookup
 * has no other index to go by (DATABASE_INDEXES.md, "Indexes that hold only filled-in fields").
 */
export const sameText = (value: string) => ({ $eq: value, $type: 'string' as const });
export const sameId = <Id>(value: Id) => ({ $eq: value, $type: 'objectId' as const });

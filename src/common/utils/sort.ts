// Default list ordering: latest first. Always sort before skip/limit so pages stay consistent.
// Documents are ordered by their business `date` where they have one, then by when they were created.
// Records saved before a schema got `timestamps: true` have no createdAt and sort after the others.
export const NEWEST_FIRST = { date: -1, createdAt: -1 } as const;
export const NEWEST_CREATED_FIRST = { createdAt: -1 } as const;
export const NEWEST_PERIOD_FIRST = { 'date.year': -1, 'date.month': -1, createdAt: -1 } as const;

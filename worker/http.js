export const json = (data, status = 200) => Response.json(data, { status });
export const badRequest = (message) => json({ error: 'bad_request', message }, 400);
export const notFound = () => json({ error: 'not_found' }, 404);

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const optNum = (v) => v == null || isNum(v);

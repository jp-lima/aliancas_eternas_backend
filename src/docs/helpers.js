export function jsonResponse(description, schema, example) {
  return {
    description,
    content: {
      'application/json': {
        schema,
        ...(example !== undefined ? { example } : {}),
      },
    },
  };
}

export function errorResponse(description, error) {
  return jsonResponse(description, { $ref: '#/components/schemas/Error' }, { error });
}

export const uuidParam = (name, description) => ({
  name,
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
  description,
});

export const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

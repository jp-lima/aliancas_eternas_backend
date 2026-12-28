const TYPE_PRIORITY = {
  FEMININO: 0,
  MASCULINO: 1,
  UNICO: 2,
};

export function selectionMatchesProductPair(pair, sizes = []) {
  if (!Array.isArray(sizes) || sizes.length === 0) return false;

  if (!pair) {
    return sizes.length === 1 && sizes[0]?.type === 'UNICO';
  }

  const types = new Set(sizes.map((size) => size?.type));
  return (
    sizes.length === 2 &&
    types.has('FEMININO') &&
    types.has('MASCULINO') &&
    !types.has('UNICO')
  );
}

export function sortSizesForDisplay(sizes = []) {
  return [...sizes].sort((a, b) => {
    const typeDiff = (TYPE_PRIORITY[a.type] ?? 99) - (TYPE_PRIORITY[b.type] ?? 99);
    if (typeDiff !== 0) return typeDiff;
    return Number(a.size) - Number(b.size);
  });
}

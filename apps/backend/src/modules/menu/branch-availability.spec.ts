import { buildBranchAvailability } from './branch-availability';

const branches = [
  { id: 'b1', name: 'Main' },
  { id: 'b2', name: 'Downtown' },
];
const item = (
  id: string,
  branchId: string,
  name: string,
  isActive: boolean,
  price: number,
  cat = 'Mains',
) => ({
  id,
  branchId,
  name,
  isActive,
  price,
  category: { name: cat },
});

describe('buildBranchAvailability', () => {
  it('lines up the same item across branches, with its own price and switch', () => {
    const { rows } = buildBranchAvailability(branches, [
      item('i1', 'b1', 'Pizza', true, 10),
      item('i2', 'b2', 'pizza ', false, 12),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].cells.b1).toEqual({
      itemId: 'i1',
      isActive: true,
      price: 10,
    });
    expect(rows[0].cells.b2).toEqual({
      itemId: 'i2',
      isActive: false,
      price: 12,
    });
  });
  it('leaves a null cell where a branch does not carry the item', () => {
    const { rows } = buildBranchAvailability(branches, [
      item('i1', 'b1', 'Soup', true, 4),
    ]);
    expect(rows[0].cells.b2).toBeNull();
  });
  it('keeps categories apart and sorts rows', () => {
    const { rows } = buildBranchAvailability(branches, [
      item('i1', 'b1', 'Tea', true, 2, 'Drinks'),
      item('i2', 'b1', 'Tea', true, 3, 'Specials'),
      item('i3', 'b1', 'Apple', true, 1, 'Drinks'),
    ]);
    expect(rows.map((r) => `${r.category}/${r.name}`)).toEqual([
      'Drinks/Apple',
      'Drinks/Tea',
      'Specials/Tea',
    ]);
  });
});

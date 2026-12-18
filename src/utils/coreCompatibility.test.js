// @ts-check
import { describe, it, expect } from 'vitest';
import { parse, toFlowGraph } from '@wiremark/core';
import WiremarkDocument from '../domain/WiremarkDocument.js';
import { updateElementTokens } from './treeOps.js';
import { setKeylessLabel } from './tokenEdit.js';
import { safeRender } from './wmRender.js';

const SOURCE = `Flow TD
Wireframe #login
  Button "Sign in" href=#members,#admins // Keep both outcomes
  Table
    TableRow
      TableCell
        Typography "Ada"
      TableCell align=right
        Button "Edit" outlined
Wireframe #members
  Button "Sign out" to=#login
Wireframe #admins
  Button "Sign out" to=#login
`;

describe('Core 0.3 editable model compatibility', () => {
  it('preserves branching, nested cells and comments through a property edit', () => {
    const doc = WiremarkDocument.parse(SOURCE);
    const button = doc.findById('0.0');
    const result = updateElementTokens(doc, '0.0', setKeylessLabel(button.tokens, 'Continue'));
    const source = result.doc.serialize();
    expect(source).toContain('Button "Continue" href=#members,#admins // Keep both outcomes');
    expect(source).toContain('      TableCell align=right\n        Button "Edit" outlined');
    expect(WiremarkDocument.parse(source).serialize()).toBe(source);
    expect(result.selectedId).toBe('0.0');
    expect(toFlowGraph(parse(source)).edges).toHaveLength(4);
    expect(safeRender(source).diagnostics).toEqual([]);
  });

  it('exposes nested cell children to structural editing', () => {
    const doc = WiremarkDocument.parse(SOURCE);
    const cell = doc.findById('0.1.0.1');
    expect(cell.component).toBe('TableCell');
    expect(cell.allowsChildren()).toBe(true);
    expect(cell.children[0].component).toBe('Button');
  });
});

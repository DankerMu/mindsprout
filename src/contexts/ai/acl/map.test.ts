import { expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import {
  parseTreeOp as domainParseTreeOp,
  type TreeOp as DomainTreeOp,
} from '../../map/domain/tree-op';
import type {
  ColorToken as DomainColorToken,
  NewNode as DomainNewNode,
  NodeId as DomainNodeId,
} from '../../map/domain/types';
import type { colorTokenSchema } from '../domain/chat-tool';
import { type ColorToken, type NewNode, type NodeId, parseTreeOp, type TreeOp } from './map';

it('exposes the original TreeOp schema boundary and node types through the ai ACL', () => {
  expect(parseTreeOp).toBe(domainParseTreeOp);
  expectTypeOf<TreeOp>().toEqualTypeOf<DomainTreeOp>();
  expectTypeOf<NewNode>().toEqualTypeOf<DomainNewNode>();
  expectTypeOf<NodeId>().toEqualTypeOf<DomainNodeId>();
  expectTypeOf<ColorToken>().toEqualTypeOf<DomainColorToken>();
});

it("keeps the ai colour token enum equal to the map's ColorToken", () => {
  expectTypeOf<z.infer<typeof colorTokenSchema>>().toEqualTypeOf<ColorToken>();
});

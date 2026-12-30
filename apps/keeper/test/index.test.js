import path from 'path';
import { Parser, fromFile } from '@asyncapi/parser';
import {
  compileSchema,
  compileSchemas,
  validateMessage,
  compileSchemasByOperationId
} from '../src/index.js';

const parser = new Parser();
const asyncapi_v3_path = path.resolve(__dirname, '../test/__fixtures__/asyncapi-message-validation.yml');
const asyncapi_recursive_path = path.resolve(__dirname, '../test/__fixtures__/asyncapi-recursive-payload.yml');

// Single helper function that can be used differently
async function parseAsyncAPIFile() {
  const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
  return parseResult.document;
}

describe('Integration Tests for message validation module', () => {
  describe('Schema Compilation & Basic Validation', () => {
    let compiledSchema;

    beforeAll(async () => {
      const parsedAsyncAPIDocument = await parseAsyncAPIFile();
      const firstSchema = parsedAsyncAPIDocument.schemas().all()[0].json();
      compiledSchema = compileSchema(firstSchema);
    });

    test('should validate a correct message against schema and return true', async () => {
      const validMessage = {
        content: 'This is a test message',
        messageId: 11
      };
      const result = validateMessage(compiledSchema, validMessage);
      expect(result.isValid).toBe(true);
      expect(result.validationErrors).toBeUndefined();
    });

    test('should return false for invalid message that does not match data type', async () => {
      const invalidMessage = {
        content: 42
      };
      const result = validateMessage(compiledSchema, invalidMessage);
      expect(result.isValid).toBe(false);
      expect(result.validationErrors.length).toBeGreaterThan(0);
    });

    test('should return false when message cannot match schema', async () => {
      const invalidMessage = 42;
      const result = validateMessage(compiledSchema, invalidMessage);
      expect(result.isValid).toBe(false);
      expect(result.validationErrors.length).toBeGreaterThan(0);
    });

    test('should return false when required field is missing', async () => {
      const invalidMessage = {
        messageId: 12
      };
      const result = validateMessage(compiledSchema, invalidMessage);
      expect(result.isValid).toBe(false);
      expect(result.validationErrors.length).toBeGreaterThan(0);
    });

    test('should throw error if message is undefined', () => {
      expect(() => validateMessage(compiledSchema, undefined)).toThrow('Invalid "message" parameter');
    });

    test('should throw error if compiledSchema is not a function', () => {
      expect(() => validateMessage({}, { content: 'test' })).toThrow('Invalid "compiledSchema" parameter');
    });
  });

  describe('compileSchemas utility function', () => {
    test('should compile multiple schemas successfully', async () => {
      const parsedAsyncAPIDocument = await parseAsyncAPIFile();
      const allSchemas = parsedAsyncAPIDocument.schemas().all();
      const rawSchemas = allSchemas.map(schema => schema.json());
      const compiledSchemas = compileSchemas(rawSchemas);

      expect(Array.isArray(compiledSchemas)).toBe(true);
      expect(compiledSchemas.length).toBe(rawSchemas.length);
      compiledSchemas.forEach(schema => {
        expect(typeof schema).toBe('function');
      });
    });

    test('should throw error if schemas parameter is not an array', () => {
      expect(() => compileSchemas({})).toThrow('Invalid "schemas" parameter');
    });
  });

  describe('Operation-Specific Validation', () => {
    let compiledSchemas;
    let compiledSchema;

    beforeAll(async () => {
      compiledSchemas = await compileSchemasByOperationId(asyncapi_v3_path, 'sendHelloMessage');
      compiledSchema = compiledSchemas[0];
    });

    test('should validate a correct message against operation schema and return true', async () => {
      const validMessage = {
        content: 'This is a operation test message'
      };
      const result = validateMessage(compiledSchema, validMessage);
      expect(result.isValid).toBe(true);
    });

    test('should return false for invalid message against operation schema', async () => {
      const invalidMessage = {
        messageId: 10
      };
      const result = validateMessage(compiledSchema, invalidMessage);
      expect(result.isValid).toBe(false);
      expect(result.validationErrors.length).toBeGreaterThan(0);
    });

    test('should throw error for invalid operationId', async () => {
      await expect(
        compileSchemasByOperationId(asyncapi_v3_path, 'nonExistentOperation')
      ).rejects.toThrow('Operation with ID "nonExistentOperation" not found');
    });

    test('should throw error for empty operationId', async () => {
      await expect(
        compileSchemasByOperationId(asyncapi_v3_path, '')
      ).rejects.toThrow('Invalid "operationId" parameter');
    });

    test('should throw error when AsyncAPI document is invalid', async () => {
      const invalidPath = path.resolve(__dirname, '../test/__fixtures__/asyncapi-invalid.yml');
      await expect(
        compileSchemasByOperationId(invalidPath, 'sendHelloMessage')
      ).rejects.toThrow(/^Failed to parse AsyncAPI document:/);
    });
  });

  describe('Recursive payload schemas', () => {
    let compiledSchema;

    beforeAll(async () => {
      const compiledSchemas = await compileSchemasByOperationId(asyncapi_recursive_path, 'sendComment');
      expect(compiledSchemas.length).toBe(1);
      compiledSchema = compiledSchemas[0];
    });

    test('should validate a nested recursive message', () => {
      const result = validateMessage(compiledSchema, {
        text: 'a',
        replies: [{ text: 'b', replies: [{ text: 'c' }] }]
      });
      expect(result.isValid).toBe(true);
    });

    test('should reject a nested reply that misses a required field', () => {
      const result = validateMessage(compiledSchema, {
        text: 'a',
        replies: [{ text: 'b', replies: [{}] }]
      });
      expect(result.isValid).toBe(false);
      expect(result.validationErrors.length).toBeGreaterThan(0);
    });

    test('should reject a top-level message that misses a required field', () => {
      const result = validateMessage(compiledSchema, { replies: [] });
      expect(result.isValid).toBe(false);
    });

    test('should compile a circular schema object without mutating it', () => {
      const node = {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string' } }
      };
      node.properties.children = { type: 'array', items: node };

      const validator = compileSchema(node);

      expect(validateMessage(validator, { name: 'a', children: [{ name: 'b' }] }).isValid).toBe(true);
      expect(validateMessage(validator, { name: 'a', children: [{}] }).isValid).toBe(false);
      expect(node.properties.children.items).toBe(node);
    });
  });

  describe('Recursive schema edge cases', () => {
    test('percent-encodes pointer segments in generated references', () => {
      const inner = { type: 'object', properties: {} };
      inner.properties.self = inner;
      const schema = { type: 'object', properties: { 'rate%': inner } };
      const validator = compileSchema(schema);
      expect(validateMessage(validator, { 'rate%': { self: { self: {} } } }).isValid).toBe(true);
      expect(validateMessage(validator, { 'rate%': { self: 42 } }).isValid).toBe(false);
    });

    test('resolves a recursive reference across nested $id scopes', () => {
      const root = {
        $id: 'https://review.example/root',
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          child: {
            $id: 'https://review.example/child',
            type: 'object',
            properties: {}
          }
        }
      };
      root.properties.child.properties.back = root;
      const validator = compileSchema(root);
      expect(
        validateMessage(validator, { text: 'a', child: { back: { text: 'b' } } }).isValid
      ).toBe(true);
      expect(validateMessage(validator, { text: 'a', child: { back: {} } }).isValid).toBe(false);
    });

    test('keeps the enclosing resource for a fragment-only $id on a recursive node', () => {
      const schema = {
        type: 'object',
        properties: {}
      };
      const comment = {
        $id: '#comment',
        type: 'object',
        required: ['text'],
        properties: { text: { type: 'string' } }
      };
      comment.properties.reply = comment;
      schema.properties.comment = comment;
      const validator = compileSchema(schema);
      expect(
        validateMessage(validator, { comment: { text: 'a', reply: { text: 'b' } } }).isValid
      ).toBe(true);
      expect(
        validateMessage(validator, { comment: { text: 'a', reply: { reply: { text: 'c' } } } }).isValid
      ).toBe(false);
    });

    test('resolves a cross-$id cycle that targets a non-root node', () => {
      const root = {
        $id: 'https://review.example/root2',
        type: 'object',
        properties: {
          a: {
            type: 'object',
            required: ['text'],
            properties: { text: { type: 'string' } }
          }
        }
      };
      const a = root.properties.a;
      a.properties.b = {
        $id: 'https://review.example/b2',
        type: 'object',
        properties: {}
      };
      a.properties.b.properties.back = a;
      const validator = compileSchema(root);
      expect(
        validateMessage(validator, { a: { text: 'y', b: { back: { text: 'z' } } } }).isValid
      ).toBe(true);
      expect(
        validateMessage(validator, { a: { text: 'y', b: { back: { a: { text: 'q' } } } } }).isValid
      ).toBe(false);
    });

    test('preserves an own __proto__ key in const schema data', () => {
      const schema = JSON.parse('{"const":{"__proto__":{"x":1}}}');
      const validator = compileSchema(schema);
      expect(validateMessage(validator, JSON.parse('{"__proto__":{"x":1}}')).isValid).toBe(true);
      expect(validateMessage(validator, {}).isValid).toBe(false);
    });

    test('rejects a recursive reference across $id scope without an absolute resource URI', () => {
      const root = { type: 'object', properties: {} };
      root.properties.child = { $id: 'https://review.example/child', type: 'object', properties: {} };
      root.properties.child.properties.back = root;
      expect(() => compileSchema(root)).toThrow(/recursive reference across an \$id scope/);
    });

    test('replaces an anchor fragment when pointing into an anchored $id resource', () => {
      const root = {
        $id: 'https://review.example/root#anchor',
        type: 'object',
        properties: {
          a: { type: 'string' },
          inner: {
            $id: 'https://review.example/child',
            type: 'object',
            properties: {}
          }
        }
      };
      root.properties.inner.properties.back = root.properties.a;
      root.properties.inner.properties.anchor = root;
      const validator = compileSchema(root);
      expect(
        validateMessage(validator, {
          a: 'top',
          inner: { back: 'nested', anchor: { a: 'x' } }
        }).isValid
      ).toBe(true);
      expect(
        validateMessage(validator, {
          a: 'top',
          inner: { back: 42 }
        }).isValid
      ).toBe(false);
    });

    test('handles shared schema nodes and shared default data without expanding paths', () => {
      const node = {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'integer' } }
      };
      const sharedDefault = { id: 1 };
      const root = { type: 'object', properties: {}, default: sharedDefault };
      let current = root;
      for (let i = 0; i < 18; i++) {
        const next = {
          type: 'object',
          properties: {},
          default: sharedDefault
        };
        current.properties.left = next;
        current.properties.right = next;
        current = next;
      }
      current.properties.leafA = node;
      current.properties.leafB = node;
      const started = Date.now();
      const validator = compileSchema(root);
      expect(Date.now() - started).toBeLessThan(2000);
      let validInput = { leafA: { id: 1 }, leafB: { id: 2 } };
      let invalidInput = { leafA: { id: 'bad' } };
      for (let i = 0; i < 18; i++) {
        validInput = { left: validInput };
        invalidInput = { left: invalidInput };
      }
      expect(validateMessage(validator, {}).isValid).toBe(true);
      expect(validateMessage(validator, validInput).isValid).toBe(true);
      expect(validateMessage(validator, invalidInput).isValid).toBe(false);
      expect(root.default).toEqual({ id: 1 });
      expect(root.default.$ref).toBeUndefined();
    });

    test('keeps shared schemas in their own $id resource scope', () => {
      const root = {
        $id: 'https://scope.example/root',
        type: 'object',
        definitions: { X: { type: 'string' } },
        properties: {
          child: {
            $id: 'https://scope.example/child',
            type: 'object',
            definitions: { X: { type: 'integer' } },
            properties: {}
          }
        }
      };
      const shared = { $ref: '#/definitions/X' };
      root.properties.child.properties.value = shared;
      root.properties.b = shared;
      const validator = compileSchema(root);
      expect(validateMessage(validator, { b: 'ok', child: { value: 42 } }).isValid).toBe(true);
      expect(validateMessage(validator, { b: 42, child: { value: 42 } }).isValid).toBe(false);
      expect(validateMessage(validator, { b: 'ok', child: { value: 'bad' } }).isValid).toBe(false);
    });

    test('rewrites recursion under a property named like a data keyword', () => {
      const schema = { type: 'object', properties: {} };
      schema.properties.default = schema;
      const validator = compileSchema(schema);
      expect(validateMessage(validator, {}).isValid).toBe(true);
      expect(validateMessage(validator, { default: { default: {} } }).isValid).toBe(true);
      expect(validateMessage(validator, { default: 1 }).isValid).toBe(false);
    });

    test('keeps existing references into shared schema descendants', () => {
      const shared = { properties: { x: { type: 'string' } } };
      const root = {
        type: 'object',
        properties: {
          value: { $ref: '#/definitions/B/properties/x' }
        },
        definitions: { A: shared, B: shared }
      };
      const validator = compileSchema(root);
      expect(validateMessage(validator, { value: 'ok' }).isValid).toBe(true);
      expect(validateMessage(validator, { value: 1 }).isValid).toBe(false);
    });

    test('does not retain failed anonymous compilations in the AJV cache', () => {
      compileSchema({ type: 'string' });
      const bad = { type: 'bad' };
      for (let i = 0; i < 20; i++) {
        expect(() => compileSchema(bad)).toThrow();
      }
      bad.type = 'string';
      const validator = compileSchema(bad);
      expect(validateMessage(validator, 'ok').isValid).toBe(true);
      expect(validateMessage(validator, 1).isValid).toBe(false);
    });

    test('recomputes a failed rewrite when the schema object changes', () => {
      const schema = { type: 'not-a-type' };
      expect(() => compileSchema(schema)).toThrow();
      schema.type = 'string';
      const validator = compileSchema(schema);
      expect(validateMessage(validator, 'ok').isValid).toBe(true);
      expect(validateMessage(validator, 1).isValid).toBe(false);
    });

    test('can retry compilation after a failed attempt registered its $id', () => {
      const schema = { $id: 'urn:review:needs-target-retry', $ref: 'urn:review:target-retry' };
      expect(() => compileSchema(schema)).toThrow();
      compileSchema({ $id: 'urn:review:target-retry', type: 'string' });
      const validator = compileSchema(schema);
      expect(validateMessage(validator, 'ok').isValid).toBe(true);
      expect(validateMessage(validator, 1).isValid).toBe(false);
    });

    test('reuses the compiled validator for the same schema object', () => {
      const schema = { $id: 'urn:review:s', type: 'object', required: ['name'], properties: { name: { type: 'string' } } };
      const compiled = compileSchemas([schema, schema]);
      expect(compiled).toHaveLength(2);
      expect(compiled[0]).toBe(compiled[1]);
      expect(validateMessage(compiled[0], { name: 'a' }).isValid).toBe(true);
      expect(validateMessage(compiled[1], {}).isValid).toBe(false);
    });
  });
});

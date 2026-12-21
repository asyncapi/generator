import path from 'path';
import { Parser, fromFile } from '@asyncapi/parser';
import {
  compileSchema,
  compileSchemas,
  validateMessage,
  compileSchemasByOperationId,
  compileSchemasForAllOperations
} from '../src/index.js';

const parser = new Parser();
const asyncapi_v3_path = path.resolve(__dirname, '../test/__fixtures__/asyncapi-message-validation.yml');
const asyncapi_v3_path_send_receive = path.resolve(__dirname, '../test/__fixtures__/asyncapi-send-receive.yml');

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

  describe('compileSchemasForAllOperations', () => {
    let compiledSchemas;

    beforeAll(async () => {
      compiledSchemas = await compileSchemasForAllOperations(asyncapi_v3_path_send_receive);
    });

    test('should return the compiled schemas of every send and receive operation by operation id', () => {
      expect(Object.keys(compiledSchemas)).toEqual(['sendChatMessage', 'receiveChatMessage', 'receiveStatus', 'receivePing']);
      expect(compiledSchemas.sendChatMessage).toHaveLength(1);
      expect(compiledSchemas.receiveChatMessage).toHaveLength(1);
      expect(compiledSchemas.receiveStatus).toHaveLength(1);
      Object.values(compiledSchemas).flat().forEach((compiledSchema) => {
        expect(typeof compiledSchema).toBe('function');
      });
    });

    test('should return an empty array for an operation whose messages have no payload', () => {
      expect(compiledSchemas.receivePing).toEqual([]);
    });

    test('should validate messages with the compiled schema of a send operation', () => {
      const [compiledSchema] = compiledSchemas.sendChatMessage;
      expect(validateMessage(compiledSchema, { text: 'hello' }).isValid).toBe(true);
      const result = validateMessage(compiledSchema, { sentAt: 1 });
      expect(result.isValid).toBe(false);
      expect(result.validationErrors.length).toBeGreaterThan(0);
    });

    test('should validate messages with the compiled schema of a receive operation', () => {
      const [compiledSchema] = compiledSchemas.receiveStatus;
      expect(validateMessage(compiledSchema, { online: true }).isValid).toBe(true);
      expect(validateMessage(compiledSchema, { online: 'yes' }).isValid).toBe(false);
    });

    test('should compile a message shared by two operations once', () => {
      expect(compiledSchemas.receiveChatMessage[0]).toBe(compiledSchemas.sendChatMessage[0]);
    });

    test('should compile the same document again when its schemas have an $id', async () => {
      const compiledAgain = await compileSchemasForAllOperations(asyncapi_v3_path_send_receive);
      expect(Object.keys(compiledAgain)).toEqual(Object.keys(compiledSchemas));
      expect(validateMessage(compiledAgain.sendChatMessage[0], { text: 'hello' }).isValid).toBe(true);
    });

    test('should throw error for invalid asyncapiFilepath', async () => {
      await expect(
        compileSchemasForAllOperations('')
      ).rejects.toThrow('Invalid "asyncapiFilepath" parameter');
    });

    test('should throw error when AsyncAPI document is invalid', async () => {
      const invalidPath = path.resolve(__dirname, '../test/__fixtures__/asyncapi-invalid.yml');
      await expect(
        compileSchemasForAllOperations(invalidPath)
      ).rejects.toThrow(/^Failed to parse AsyncAPI document:/);
    });
  });
});
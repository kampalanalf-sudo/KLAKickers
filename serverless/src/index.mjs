/**
 * Deploy entry — wires createHandler() to real DynamoDB.
 * "Pure JS" so the bundle does not require a build step. The Lambda Node.js
 * runtime ships the @aws-sdk/lib-dynamodb package; it is imported lazily so
 * that importing this file without AWS never happens in tests (they import
 * src/handler.mjs directly).
 */
import { createHandler } from './handler.mjs';

const TableName = process.env.SYNC_TABLE ?? 'klakickers-sessions';

export const handler = async (event) => {
  const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
  const { DynamoDBDocumentClient, PutCommand } = await import('@aws-sdk/lib-dynamodb');
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const docClient = {
    async putItem({ TableName, Item }) {
      await client.send(new PutCommand({ TableName, Item }));
    },
  };
  return createHandler({ docClient, tableName: TableName })(event);
};

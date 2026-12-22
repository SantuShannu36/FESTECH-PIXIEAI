import serverless from 'serverless-http';
import { app } from '../../server/index.js';

export const handler = serverless(app, {
  binary: [
    'application/octet-stream',
    'application/pdf',
    'application/zip',
    'application/vnd.openxmlformats-officedocument.*',
    'application/vnd.ms-excel',
    'image/*',
    'multipart/form-data',
  ],
});

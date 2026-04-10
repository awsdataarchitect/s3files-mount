#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { InfraStack } from '../lib/infra-stack';

const app = new cdk.App();
const region = app.node.tryGetContext('region') || process.env.CDK_DEFAULT_REGION || 'us-east-2';

new InfraStack(app, `S3FilesPoC-${region}`, {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region },
});

import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';

export class InfraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // --- VPC ---
    const vpc = new ec2.Vpc(this, 'Vpc', {
      maxAzs: 1,
      subnetConfiguration: [{ name: 'Public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 }],
    });
    const subnet = vpc.publicSubnets[0];

    // --- S3 Bucket (versioning required by S3 Files) ---
    const bucket = new s3.Bucket(this, 'Bucket', {
      versioned: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // --- NLB Security Group — TCP 2049 inbound from internet ---
    const nlbSg = new ec2.SecurityGroup(this, 'NlbSg', {
      vpc,
      description: 'NLB - allow NFS inbound',
      allowAllOutbound: true,
    });
    nlbSg.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(2049), 'NFS');

    // --- Mount Target Security Group — only from NLB SG ---
    const mtSg = new ec2.SecurityGroup(this, 'MountTargetSg', {
      vpc,
      description: 'S3 Files mount target - NFS from NLB only',
      allowAllOutbound: true,
    });
    mtSg.addIngressRule(nlbSg, ec2.Port.tcp(2049), 'NFS from NLB');

    // --- IAM Role for S3 Files ---
    const role = new iam.Role(this, 'S3FilesRole', {
      assumedBy: new iam.ServicePrincipal('elasticfilesystem.amazonaws.com'),
    });
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['s3:ListBucket', 's3:ListBucketVersions'],
      resources: [bucket.bucketArn],
    }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['s3:AbortMultipartUpload', 's3:DeleteObject*', 's3:GetObject*', 's3:List*', 's3:PutObject*'],
      resources: [bucket.arnForObjects('*')],
    }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['events:DeleteRule', 'events:DisableRule', 'events:EnableRule', 'events:PutRule', 'events:PutTargets', 'events:RemoveTargets'],
      resources: [`arn:aws:events:*:${this.account}:rule/DO-NOT-DELETE-S3-Files*`],
      conditions: { StringEquals: { 'events:ManagedBy': 'elasticfilesystem.amazonaws.com' } },
    }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['events:DescribeRule', 'events:ListRuleNamesByTarget', 'events:ListRules', 'events:ListTargetsByRule'],
      resources: [`arn:aws:events:*:${this.account}:rule/*`],
    }));

    // --- S3 Files File System ---
    const fileSystem = new cdk.CfnResource(this, 'S3FilesFS', {
      type: 'AWS::S3Files::FileSystem',
      properties: {
        Bucket: bucket.bucketArn,
        RoleArn: role.roleArn,
        AcceptBucketWarning: true,
      },
    });
    fileSystem.node.addDependency(role);

    // --- S3 Files Mount Target (fixed IP so NLB target group can reference it) ---
    const mountTargetIp = '10.0.0.100';
    const mountTarget = new cdk.CfnResource(this, 'S3FilesMT', {
      type: 'AWS::S3Files::MountTarget',
      properties: {
        FileSystemId: fileSystem.getAtt('FileSystemId'),
        SubnetId: subnet.subnetId,
        SecurityGroups: [mtSg.securityGroupId],
        Ipv4Address: mountTargetIp,
      },
    });

    // --- NLB ---
    const nlb = new elbv2.NetworkLoadBalancer(this, 'NfsNlb', {
      vpc,
      internetFacing: true,
      securityGroups: [nlbSg],
      vpcSubnets: { subnets: [subnet] },
    });

    const tg = new elbv2.NetworkTargetGroup(this, 'NfsTg', {
      vpc,
      port: 2049,
      protocol: elbv2.Protocol.TCP,
      targetType: elbv2.TargetType.IP,
      healthCheck: { protocol: elbv2.Protocol.TCP },
    });
    const cfnTg = tg.node.defaultChild as cdk.CfnResource;
    cfnTg.addPropertyOverride('Targets', [{ Id: mountTargetIp, Port: 2049 }]);
    cfnTg.node.addDependency(mountTarget);

    nlb.addListener('NfsListener', { port: 2049, protocol: elbv2.Protocol.TCP, defaultTargetGroups: [tg] });

    // --- Outputs ---
    new cdk.CfnOutput(this, 'FileSystemId', { value: fileSystem.getAtt('FileSystemId').toString() });
    new cdk.CfnOutput(this, 'NlbDns', { value: nlb.loadBalancerDnsName });
    new cdk.CfnOutput(this, 'BucketName', { value: bucket.bucketName });
  }
}

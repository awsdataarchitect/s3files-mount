#!/bin/bash
set -e

FS_ID="${FS_ID:?FS_ID required}"
MOUNT_TARGET_IP="${MOUNT_TARGET_IP:?MOUNT_TARGET_IP required}"
AWS_REGION="${AWS_REGION:-us-east-2}"

mkdir -p /mnt/s3files /var/run/efs /var/log/amazon/efs

# Set region in efs-utils config
sed -i "s/^#*region = .*/region = $AWS_REGION/" /etc/amazon/efs/s3files-utils.conf

echo "📦 Mounting S3 Files ($FS_ID via $MOUNT_TARGET_IP, region=$AWS_REGION)..."
mount -t s3files -o mounttargetip=$MOUNT_TARGET_IP,nodirects3read $FS_ID /mnt/s3files
echo "✅ S3 Files mounted"

echo "🌐 Starting WebDAV (port 8080)..."
exec wsgidav --host 0.0.0.0 --port 8080 --root /mnt/s3files --auth anonymous

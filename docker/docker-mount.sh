#!/bin/bash
# docker-mount.sh — Mount S3 Files as a native Mac folder
#
# Usage:
#   ./docker/docker-mount.sh up <NLB_DNS>     # Mount S3 Files → /tmp/s3files
#   ./docker/docker-mount.sh down              # Unmount + cleanup
#   ./docker/docker-mount.sh shell             # Shell into container
#   ./docker/docker-mount.sh ls [path]         # List files
#   ./docker/docker-mount.sh cp <src> <dst>    # Copy file out
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MOUNT_POINT="/tmp/s3files"

case "${1:-help}" in
  up)
    NLB_DNS="${2:?Usage: $0 up <NLB_DNS>}"

    # Auto-detect region and FS ID from NLB DNS
    REGION=$(echo "$NLB_DNS" | grep -oE '[a-z]+-[a-z]+-[0-9]+')
    FS_ID=$(aws cloudformation describe-stacks \
      --stack-name "S3FilesPoC-${REGION}" --region "$REGION" \
      --query 'Stacks[0].Outputs[?OutputKey==`FileSystemId`].OutputValue' --output text 2>/dev/null)

    if [ -z "$FS_ID" ]; then
      echo "❌ Could not find FileSystemId from stack S3FilesPoC-${REGION}"
      exit 1
    fi

    echo "🐳 Mounting S3 Files ($FS_ID in $REGION)..."

    # Stop existing container if any
    docker compose -f "$SCRIPT_DIR/docker-compose.yml" down -v 2>/dev/null || true

    # Start container
    FS_ID="$FS_ID" MOUNT_TARGET_IP="$NLB_DNS" AWS_REGION="$REGION" \
      docker compose -f "$SCRIPT_DIR/docker-compose.yml" up -d --build

    echo "⏳ Waiting for NFS mount..."
    for i in $(seq 1 60); do
      if docker exec s3files-nfs sh -c 'mount | grep -q s3files' 2>/dev/null; then
        # Mount WebDAV on Mac
        umount "$MOUNT_POINT" 2>/dev/null || true
        mkdir -p "$MOUNT_POINT"
        sleep 2
        mount_webdav http://localhost:8080 "$MOUNT_POINT"
        echo "✅ Mounted at $MOUNT_POINT"
        echo ""
        echo "   ls $MOUNT_POINT"
        echo "   open $MOUNT_POINT          # Finder"
        echo "   $0 down                    # unmount"
        exit 0
      fi
      sleep 2
    done
    echo "❌ Mount failed. Check: docker logs s3files-nfs"
    exit 1
    ;;
  down)
    echo "🧹 Unmounting..."
    umount "$MOUNT_POINT" 2>/dev/null || true
    docker compose -f "$SCRIPT_DIR/docker-compose.yml" down -v 2>/dev/null || true
    echo "✅ Done"
    ;;
  shell)
    docker exec -it s3files-nfs sh
    ;;
  ls)
    docker exec s3files-nfs ls -la "/mnt/s3files/${2:-}"
    ;;
  cp)
    docker cp "s3files-nfs:${2:?src path}" "${3:?dst path}"
    ;;
  *)
    echo "Usage: $0 {up <NLB_DNS>|down|shell|ls [path]|cp <src> <dst>}"
    echo ""
    echo "Example:"
    echo "  $0 up S3File-NfsNl-xxx.elb.ca-central-1.amazonaws.com"
    ;;
esac

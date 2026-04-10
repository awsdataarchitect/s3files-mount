FROM amazonlinux:2023

RUN yum install -y nfs-utils && \
    curl -s https://amazon-efs-utils.aws.com/efs-utils-installer.sh | sh -s -- --install && \
    python3 -m ensurepip && python3 -m pip install -q wsgidav cheroot

# Patch efs-utils config for non-EC2 (no metadata service)
RUN sed -i 's/dns_name_format = {az_id}.{fs_id}/dns_name_format = {fs_id}/' /etc/amazon/efs/s3files-utils.conf

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 8080
CMD ["/entrypoint.sh"]

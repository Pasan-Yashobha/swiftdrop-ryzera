terraform {
  required_version = ">= 1.5"
  required_providers {
    aws   = { source = "hashicorp/aws", version = "~> 5.0" }
    tls   = { source = "hashicorp/tls", version = "~> 4.0" }
    local = { source = "hashicorp/local", version = "~> 2.0" }
  }
}

provider "aws" {
  region = var.region
}

# ---- Network: use the account's default VPC -------------------------------
data "aws_vpc" "default" {
  default = true
}

data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical
  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*"]
  }
}

# ---- SSH key pair ----------------------------------------------------------
resource "tls_private_key" "ssh" {
  algorithm = "RSA"
  rsa_bits  = 4096
}

resource "aws_key_pair" "this" {
  key_name   = "swiftdrop-tf-key"
  public_key = tls_private_key.ssh.public_key_openssh
}

resource "local_sensitive_file" "pem" {
  content         = tls_private_key.ssh.private_key_pem
  filename        = pathexpand("~/.ssh/swiftdrop-tf-key.pem")
  file_permission = "0600"
}

# ---- Firewall --------------------------------------------------------------
# Public: the two web apps and the API gateway. Admin only: SSH, the Mailpit inbox (it receives password reset
# links) and the RabbitMQ management page. Those stay closed unless var.admin_cidr_blocks is set.
locals {
  public_ports = {
    http     = 80
    gateway  = 8080
    merchant = 4201
    admin    = 4202
  }
  admin_ports = {
    ssh       = 22
    mailpit   = 8025
    rabbit_ui = 15672
  }
}

resource "aws_security_group" "this" {
  name        = "swiftdrop-tf-sg"
  description = "SwiftDrop demo server"
  vpc_id      = data.aws_vpc.default.id

  dynamic "ingress" {
    for_each = local.public_ports
    content {
      description = ingress.key
      from_port   = ingress.value
      to_port     = ingress.value
      protocol    = "tcp"
      cidr_blocks = ["0.0.0.0/0"]
    }
  }

  dynamic "ingress" {
    for_each = length(var.admin_cidr_blocks) > 0 ? local.admin_ports : {}
    content {
      description = "${ingress.key} (admin only)"
      from_port   = ingress.value
      to_port     = ingress.value
      protocol    = "tcp"
      cidr_blocks = var.admin_cidr_blocks
    }
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# ---- Elastic IP first, so user-data can use the public address -------------
resource "aws_eip" "this" {
  domain = "vpc"
}

resource "aws_instance" "this" {
  ami                    = data.aws_ami.ubuntu.id
  instance_type          = var.instance_type
  key_name               = aws_key_pair.this.key_name
  vpc_security_group_ids = [aws_security_group.this.id]

  root_block_device {
    volume_size = var.disk_gb
    volume_type = "gp3"
  }

  # The script runs on Ubuntu: strip CR in case a Windows checkout converted the template to CRLF.
  user_data = replace(templatefile("${path.module}/user-data.sh.tpl", {
    public_ip = aws_eip.this.public_ip
    repo_url  = var.repo_url
    branch    = var.branch
  }), "\r\n", "\n")
  user_data_replace_on_change = true

  tags = { Name = "swiftdrop-server" }
}

resource "aws_eip_association" "this" {
  instance_id   = aws_instance.this.id
  allocation_id = aws_eip.this.id
}

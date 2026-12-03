variable "region" {
  type    = string
  default = "ap-southeast-2"
}

variable "instance_type" {
  type    = string
  default = "m7i-flex.large" # 2 vCPU / 8 GB: largest free-plan type that fits 14 JVMs + infra (with swap)
}

variable "disk_gb" {
  type    = number
  default = 40
}

variable "repo_url" {
  type    = string
  default = "https://github.com/Pasan-Yashobha/swiftdrop-ryzera.git"
}

variable "branch" {
  type    = string
  default = "main"
}

variable "admin_cidr_blocks" {
  type        = list(string)
  default     = []
  description = "CIDR blocks that may reach SSH, the Mailpit inbox and the RabbitMQ management page, for example [\"203.0.113.7/32\"]. Empty keeps those three ports closed."

  validation {
    condition     = alltrue([for c in var.admin_cidr_blocks : can(cidrnetmask(c))]) && !contains(var.admin_cidr_blocks, "0.0.0.0/0")
    error_message = "admin_cidr_blocks must be valid IPv4 CIDR blocks and must not be 0.0.0.0/0."
  }
}

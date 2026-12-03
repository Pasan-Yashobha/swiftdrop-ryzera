output "public_ip" {
  value = aws_eip.this.public_ip
}

output "merchant_portal_url" {
  value = "http://${aws_eip.this.public_ip}:4201"
}

output "admin_console_url" {
  value = "http://${aws_eip.this.public_ip}:4202"
}

output "gateway_url" {
  value = "http://${aws_eip.this.public_ip}:8080"
}

output "ssh_command" {
  value = "ssh -i ~/.ssh/swiftdrop-tf-key.pem ubuntu@${aws_eip.this.public_ip}"
}

output "watch_bootstrap_log" {
  value = "sudo tail -f /var/log/swiftdrop-bootstrap.log"
}

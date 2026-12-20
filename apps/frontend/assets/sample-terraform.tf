# A sample for the Terraform importer. The values are made up.
resource "aws_db_instance" "ledger" {
  engine              = "postgres"
  multi_az            = true
  publicly_accessible = true
  password            = "made-up-password"
}

resource "aws_sqs_queue" "events" {
  name = "events"
}

resource "aws_ecs_service" "api" {
  desired_count = 2
  environment = {
    DATABASE_HOST = aws_db_instance.ledger.address
    QUEUE_URL     = "${aws_sqs_queue.events.url}"
  }
}

resource "aws_s3_bucket" "logs" {}

module "network" {
  source = "./network"
}

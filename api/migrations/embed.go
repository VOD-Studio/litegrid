package migrations

import "embed"

// FS embeds all SQL migration files for runtime and test execution.
//
//go:embed *.sql
var FS embed.FS

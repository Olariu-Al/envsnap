# Records the README demo: vhs demo.tape  ->  docs/demo.gif
# Live 1Claw calls (about 15). Needs a filled-in .env, and `envsnap` on PATH (npm link).
# Versions survive a delete, so use a project folder name you have not pushed before.
Output docs/demo.gif

Set Shell bash
Set FontSize 15
Set Width 1300
Set Height 820
Set Padding 20
Set TypingSpeed 30ms

Hide
Type `export PS1='> ' && mkdir -p /tmp/envsnap-demo/acme-shop && cd /tmp/envsnap-demo/acme-shop && printf 'DATABASE_URL=postgres://shop:pw1@localhost/shop\nSTRIPE_KEY=sk_test_51xxxx\nDEBUG=true\n' > .env && clear` Enter
Show

Type "# envsnap: version control for .env files, kept in a 1Claw vault" Enter
Type "envsnap push" Enter
Wait@20s
Sleep 2s

Type "# staging moves the DB, drops DEBUG, adds Sentry" Enter
Type `printf 'DATABASE_URL=postgres://shop:pw2@db.internal/shop\nSTRIPE_KEY=sk_test_51xxxx\nSENTRY_DSN=https://abc@sentry.example/1\n' > .env` Enter
Type "envsnap push" Enter
Wait@20s
Sleep 2s

Type "# history from metadata only: nothing is decrypted" Enter
Type "envsnap log" Enter
Wait@20s
Sleep 2s
Type "envsnap diff 1" Enter
Wait@20s
Sleep 3s

Type "clear" Enter
Type "# run the app with the bundle as env vars: no .env needed on disk" Enter
Type "rm .env" Enter
Type `envsnap run -- node -e 'console.log("db host:", new URL(process.env.DATABASE_URL).host)'` Enter
Wait@20s
Sleep 2s

Type "# the new DB is down? roll back. History is kept." Enter
Type "envsnap rollback 1" Enter
Wait@20s
Type "envsnap log" Enter
Wait@20s
Sleep 6s

# Records docs/demo.mp4 + docs/demo.gif from live 1Claw calls: vhs docs/demo.tape
# Versions survive a delete, so the demo folder name must not have been pushed before.
Output docs/demo.mp4
Output docs/demo.gif
Set Shell bash
Set FontSize 18
Set Width 1280
Set Height 720
Set Padding 20
Set TypingSpeed 25ms
Set Theme "Catppuccin Mocha"

Hide
Type `export PS1='> ' && alias envsnap="node $PWD/src/envsnap.ts" && set -a && . ./.env && set +a && mkdir -p /tmp/envsnap-demo/coffee-shop && cd /tmp/envsnap-demo/coffee-shop && printf 'DATABASE_URL=postgres://shop:pw1@localhost/shop\nSTRIPE_KEY=sk_test_51xxxx\nDEBUG=true\n' > .env && clear` Enter
Show

Type "# envsnap: version control for .env files, kept in a 1Claw vault" Enter
Type "envsnap push" Enter
Wait@20s
Sleep 1s
Type "# staging moves the DB, drops DEBUG, adds Sentry" Enter
Type `printf 'DATABASE_URL=postgres://shop:pw2@db.internal/shop\nSTRIPE_KEY=sk_test_51xxxx\nSENTRY_DSN=https://abc@sentry.example/1\n' > .env && envsnap push` Enter
Wait@20s
Sleep 2s
Type "# history from 1Claw version metadata only: nothing is decrypted" Enter
Type "envsnap log" Enter
Wait@20s
Type "envsnap diff 1" Enter
Wait@20s
Sleep 3s
Type "clear" Enter
Type "# run the app with the bundle as env vars: no .env on disk" Enter
Type `rm .env && envsnap run -- node -e 'console.log("db host:", new URL(process.env.DATABASE_URL).host)'` Enter
Wait@20s
Sleep 2s
Type "# the new DB is down? roll back. History is kept." Enter
Type "envsnap rollback 1 && envsnap log" Enter
Wait@20s
Sleep 4s

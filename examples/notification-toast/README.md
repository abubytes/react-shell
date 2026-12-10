# notification-toast

Toasts that spring in and out, in one file: [src/toasts.tsx](src/toasts.tsx).

```sh
bun run examples/notification-toast/src/toasts.tsx
```

Send one from another terminal (`socat` speaks the newline-delimited JSON control socket):

```sh
echo '{"cmd":"notify","appName":"me","summary":"Hello","body":"From the shell"}' \
  | socat - UNIX-CONNECT:$XDG_RUNTIME_DIR/react-shell-notify.sock
```

`notify-send` does not reach these toasts yet: react-shell does not own `org.freedesktop.Notifications`.

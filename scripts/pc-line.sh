#!/bin/sh
# The only thing the key of the user's PC can run on this server. It keeps the line for YouTube open and does nothing else.
# A PC that fell asleep leaves a dead line behind, which can keep the port for hours. The newest line ends the older ones.
ended=
for pid in $(pgrep -u "$(id -u)" -f pc-line.sh); do
  [ "$pid" = "$$" ] && continue
  parent=$(ps -o ppid= -p "$pid" | tr -d ' ')
  case $(ps -o comm= -p "${parent:-0}") in
    sshd*) [ "$parent" = "$PPID" ] || { kill "$parent" && ended=yes; } ;;
  esac
done
# This line did not get the port, so the PC has to call again.
[ "$ended" ] && { echo again; exit 0; }
# Words on the line are how the server notices that the PC is gone.
while echo open; do sleep 60; done

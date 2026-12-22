# A picker to start from

This is the smallest working level 3 integration: the person picks a page from
their shelf, and its text reaches the conversation. It works in no app yet.
You make it work in yours.

`picker.py` does the four things a picker does:

1. It searches the shelf with the person's words: `sediment search <words> --json --no-launch`.
2. It prints numbered rows: title, date and tags.
3. It reads the row the person picks: `sediment read <link> --json --no-launch`.
4. It hands the page to the conversation: a lead-in that says what follows,
   then the page as the person sees it, with what they ticked, typed or chose,
   then what the page saved. Here, it prints them. When Sediment can't show the
   page, or is too old to, the text in its file goes in instead.

Before all that, it runs the capability check, `sediment --version --json`.
When Sediment isn't running, isn't installed or is too old, it says so in one
plain line.

The lead-in is three lines: the title, the link, and a line that says plainly
what follows, so the agent reads it as the page and not as a
quote. `lead_in` in `picker.py` builds it, and CONTRIBUTING.md says why.

```
python3 picker.py quarterly
python3 picker.py quarterly --pick 1
```

## Make it yours

1. Copy this folder to the root of the repository, and rename it. Use
   lowercase letters, digits and hyphens, such as `myapp-shelf`.
2. In `integration.json`, set `name` to the folder's new name. Set the title,
   the description, your name and GitHub login, and your app in `harnesses`.
3. Change `hand_to_conversation` in `picker.py`. That is the last step: how
   your app puts text in the conversation. Everything before it stays the same
   in every app.
4. Run the kit, and keep `test.py` passing:

   ```
   kit/check-integration myapp-shelf
   ```

`CONTRIBUTING.md`, at the root of the repository, says the rest.

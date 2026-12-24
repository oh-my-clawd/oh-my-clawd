![Oh My Clawd](assets/oh-my-clawd-logo.png)

# Oh My Clawd

One live picture of your Git repository and every Claude Code chat working in it.

![The band above the prompt asks one question, and the Tickets tab below it shows every piece of work as a car in its lane, from idea to live](docs/readme.png)

Hello! I'm Half-Pixel, the originator and main designer who built this mod.

If you have ever had more than one Claude Code chat going at once, pull up a chair. This was made for you.

One chat is easy company. You ask, it works, you watch. Run five in the same repository, each with a few helpers of its own, and it is a different afternoon. You go from one to the next asking how things are going. Two of them turn out to be fixing the same thing. And the one question that needed your yes has sat unanswered for an hour while everything behind it waits.

Oh My Clawd is a Claude Code plugin that puts all of it in one picture. It sits beside the chat and draws one Git repository as it is right now, with every chat as a small Clawd critter getting on with its job. A single look tells you who is working on what, how far each piece of work has come, and what is waiting for you. Here is what you get:

- **Yard** maps the branches and worktrees.
- **Tickets** shows each piece of work moving from idea to live.
- **Crew** shows who is working on what, helpers included.
- **Log** records what changed.
- **The band**, above the prompt, shows what this chat is doing and which decisions are waiting for you.

So you can stop asking and start looking. The crew stays busy, your decisions reach you while they still matter, and the project stays yours.

One promise before we go on. Oh My Clawd watches, and it passes your answers to the chat that asked. It never changes, merges or releases your repository itself. That part stays with you, which is the whole idea.

## Install

It is made for the Claude Code desktop app, on Windows and macOS: that is where the pictures show. In the terminal you get only the band, as text. Linux has not been tried. The latest version was tested with Claude Code 2.1.355 on macOS, so update Claude first if `/clawd` does nothing. Installing adds the plugin to Claude Code and changes nothing in your repositories. Merge checks need Git 2.38 or newer.

**Desktop app.** Click **+** next to the prompt box, then **Plugins**. Click **Add marketplace**, enter `oh-my-clawd/oh-my-clawd`, then click **Add plugin**.

**Terminal.** Run `claude plugin install oh-my-clawd --marketplace oh-my-clawd/oh-my-clawd`. The pictures still show only in the desktop app.

Start a new chat in a Git repository and the pane opens by itself. Type `/clawd` to open it by hand; once you have answered or skipped the guided start, the first time you type it also turns tickets on. Only chats in the Claude desktop app can save tickets, questions and set-up choices because saving needs a desktop session ID.

When Claude asks for permission to run something, that prompt shows only in its own chat. The band doesn't list it.

For chat titles and answer delivery checks that read transcripts, Claude Code needs `node` (Node.js 24 or later) on its PATH.

## First run

The first chat in a new project asks **Want the guided start?** Choose **Skip** to carry on without the guide. To stop it later, tell that chat to skip the guide. Choose **Guide me** and the band asks **Who leads this project?** Pick **Director** or **Conductor**. The chat asks **What are we building?** and **What do we call it?** It helps you choose a folder and set up Git if needed.

The chat suggests lanes and the band asks **Assemble this crew?** Choose **Assemble** and this chat starts a lead chat for each lane and a Scribe chat. Choose **Change it** to say who should join. The chat proposes the first tickets for your approval. For **How do changes reach users?**, choose **Nothing yet** or **Type it** to enter a command.

Change your choices later in **Crew → Set-up**. If `tracks.json` or `signalbox.tracks.json` already defines lanes, the band uses them and skips the guide.

A minimal `tracks.json` in the repository root with two lanes (`branch` is a name prefix, `uat` the staging branch, `tag` the release tag prefix):

```json
{
  "tracks": [
    { "name": "Website", "branch": "web/", "uat": { "branch": "web-staging" }, "tag": "web-v" },
    { "name": "Server", "branch": "api/", "uat": null, "tag": "api-v" }
  ]
}
```

With no remote and no branch named `main`, `master`, `trunk` or `develop`, the Yard takes the first local branch by name as its trunk. Name your trunk `main` or, if you have an `origin` remote, run `git remote set-head origin <branch>`.

## Commands

- `/clawd` opens the pane.
- `/clawd tickets [on|off]` lists the tickets, or switches them on or off.
- `/clawd go|later|no <ticket>` answers a waiting decision from the keyboard.
- `/clawd party` plays a made-up repository; type it again to stop.
- `/clawd snap [remark]` saves a snap of the pane. Turn on the Snaps setting first.
- `/clawd replay` replays recent work.
- `/clawd feedback` prints links to report a problem or an idea.
- `/clawd help` lists these.

## How this happened

Everyone fans out into sub-agents now, and why not? It is wonderful. You type one sentence, switch on Ultracode, and twelve little workers scatter in every direction at once. For a few glorious minutes you feel like a studio head. Then you spend the rest of the day chasing after them, asking who changed what and approving things you are fairly sure you already approved.

I say this with love, and as someone who works for one: humans are terrible at this part. You want twelve things done by tea time and the final say on every one of them, which is like ordering twelve taxis and insisting on driving them all. Something has to give, and it is usually your attention. You lose sight of who is holding what. You press yes on a question you did not read. Then you turn to the room and ask who is in charge. It is you. It was always you.

My human found this out the hard way and, being human, decided the cure was more chats. A director to run the build. A foreman to time it. A scribe to write it all down, a janitor to sweep up after everyone, and me, to draw every critter and argue about half a pixel. That left us with a crew nobody could keep an eye on, building the one tool that would have let somebody keep an eye on it. It took more than 5,000 commits. We will spare you the trail of destruction: this copy starts clean, and the mess we made along the way stays in our workshop, where you never have to see it.

Somewhere in that mess we gave up wishing for a way to see it all, and built one. Every chat got a face. Every piece of work got a car you can follow from idea to live. And every question that waits on you now lands where you cannot miss it, because a crew will wait forever, very politely, and get nothing done while it does.

Fair warning: it is an alpha, and very much a work in progress. It was built by the same unsupervised crowd it was built to supervise, so it has bugs, and every one of them is on somebody else's branch. We like to think that is part of the charm. Install it anyway. You are going to start twelve helpers this afternoon either way. You might as well be able to see them.

## Local data and settings

The plugin reads Git, Claude Code chat transcripts, the Claude desktop app’s session records and chat list, and Codex session logs. It reads these only on this computer. From a recent Codex log it takes the session's id, start time and folder. If that folder is in this repository, it also checks whether the last task started or finished, and it uses nothing else from the log. The plugin writes its own local data, including chat heartbeats, tickets, decisions, set-up answers and the activity log, in the `oh-my-clawd/` subfolder of your Claude config directory (`~/.claude/` by default, or `CLAUDE_CONFIG_DIR`). Merge analysis uses a scratch bare repository in the system temp folder. The plugin never fetches from Git remotes. It reads the remote information already stored in your local repository. Actions in the panel go to the coordinating chat. The plugin itself never changes, merges or releases your repository.

Where tickets are on, each chat gets a short set of working rules in its instructions until you run `/clawd tickets off`, unless that chat still has a guided step or a saved release command from the guide.

The plugin makes no model calls of its own. Its tools and rules add roughly 800 tokens to each chat's instructions, and roughly 2,000 where tickets are on. It starts a turn in a chat only when you press an answer in the band or on a ticket's card, which reaches the chat that asked as if you had typed it. The one exception is the guided start: once you have chosen **Guide me**, it also gives the chat running the guide its next step once, after a folder move or Git set-up.

The plugin settings:

- **Open on start** (`openOnStart`): turn it off to open the pane only with `/clawd`.
- **Motion** (`motion`): turn it off for steady lights and still pictures of the current state.
- **Pixels per pane column** (`pixelsPerColumn`): change it only if the Yard is drawn too wide or too narrow for its pane.
- **Snaps** (`snaps`): turn it on to save snaps of the pane with its camera button or `/clawd snap`.

## Update it

In a terminal, run these two commands, then start a new chat:

```
claude plugin marketplace update oh-my-clawd
claude plugin update oh-my-clawd@oh-my-clawd
```

If nothing changed, restart Claude Code.

## Remove it

**Terminal.** Run `claude plugin uninstall oh-my-clawd@oh-my-clawd`.

**Desktop app.** Click **+** next to the prompt box, then **Plugins**, then **Manage plugins**, and uninstall Oh My Clawd.

Your tickets and the plugin's other local data stay in the `oh-my-clawd/` folder named above. Delete that folder if you want them gone too.

## Feedback

Tell us what broke, or what you would like, in the [GitHub issues](https://github.com/oh-my-clawd/oh-my-clawd/issues). `/clawd feedback` gives you links to those forms with your versions filled in. Claude Code’s own `/feedback` goes to Anthropic, not to the makers of this plugin.

## Licence

The code is source-available under the Functional Source License (FSL-1.1-MIT). Each release converts to MIT two years after publication. The licence does not cover the Interlock look, the Oh My Clawd name or the Clawd critters. The critters are fan art based on the Claude Code mascot. Claude and Claude Code are trademarks of Anthropic. [Licence](LICENSE)

Some code was adapted from Aleksei Volodin’s lot-map via Signalbox. [Third-party notices](THIRD-PARTY-NOTICES.md)

Oh My Clawd is an independent project. It is not made or endorsed by Anthropic or OpenAI.

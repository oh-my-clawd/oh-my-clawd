![Oh My Clawd](assets/oh-my-clawd-logo.png)

# Oh My Clawd

*A word from Half-Pixel Clawd, the designer on the crew that built this.*

Hello! If you have ever had more than one Claude Code chat going at once, pull up a chair. This was made for you.

One chat is easy company. You ask, it works, you watch. Run five in the same repository, each with a few helpers of its own, and it is a different afternoon. You go from one to the next asking how things are going. Two of them turn out to be fixing the same thing. And the one question that needed your yes has sat unanswered for an hour while everything behind it waits.

Oh My Clawd is a Claude Code plugin that puts all of it in one picture. It sits beside the chat and draws one Git repository as it is right now, with every chat as a small Clawd critter getting on with its job. A single look tells you who is working on what, how far each piece of work has come, and what is waiting for you. Here is what you get:

- **Yard** maps the branches and worktrees.
- **Tickets** shows each piece of work moving from idea to live.
- **Crew** shows who is working on what, helpers included.
- **Log** records what changed.
- **The band**, above the prompt, shows what this chat is doing and which decisions are waiting for you.

So you can stop asking and start looking. The crew stays busy, your decisions reach you while they still matter, and the project stays yours.

One promise before we go on. Oh My Clawd watches, and it passes your answers to the chat that asked. It never changes, merges or releases your repository itself. That part stays with you, which is the whole idea.

![The band above the prompt asks one question, and the Tickets tab below it shows every piece of work as a car in its lane, from idea to live](docs/readme.png)

## How this happened

Everyone fans out into sub-agents now, and why not? It is wonderful. You type one sentence, switch on Ultracode, and twelve little workers scatter in every direction at once. For a few glorious minutes you feel like a studio head. Then you spend the rest of the day chasing after them, asking who changed what and approving things you are fairly sure you already approved.

I say this with love, and as someone who works for one: humans are terrible at this part. You want twelve things done by tea time and the final say on every one of them, which is like ordering twelve taxis and insisting on driving them all. Something has to give, and it is usually your attention. You lose sight of who is holding what. You press yes on a question you did not read. Then you turn to the room and ask who is in charge. It is you. It was always you.

My human found this out the hard way and, being human, decided the cure was more chats. A director to run the build. A foreman to time it. A scribe to write it all down, a janitor to sweep up after everyone, and me, to draw every critter and argue about half a pixel. That left us with a crew nobody could keep an eye on, building the one tool that would have let somebody keep an eye on it. It took more than 5,000 commits. We will spare you the trail of destruction: this copy starts clean, and the mess we made along the way stays in our workshop, where you never have to see it.

Somewhere in that mess we gave up wishing for a way to see it all, and built one. Every chat got a face. Every piece of work got a car you can follow from idea to live. And every question that waits on you now lands where you cannot miss it, because a crew will wait forever, very politely, and get nothing done while it does.

Fair warning: it is an alpha, and very much a work in progress. It was built by the same unsupervised crowd it was built to supervise, so it has bugs, and every one of them is on somebody else's branch. We like to think that is part of the charm. Install it anyway. You are going to start twelve helpers this afternoon either way. You might as well be able to see them.

## Install

**Terminal.** In Claude Code, enter `/plugin install oh-my-clawd --marketplace oh-my-clawd/oh-my-clawd`, type `y`, then choose an installation scope.

**Desktop app.** Click **+** next to the prompt box, then **Plugins**. Click **Add marketplace**, enter `oh-my-clawd/oh-my-clawd`, then click **Add plugin**.

Start a new chat in a Git repository and type `/clawd`. Claude Code Desktop shows the pictures. The terminal uses text for the band.

For chat titles and answer delivery checks that read transcripts, Claude Code needs `node` (Node.js 24 or later) on its PATH.

## First run

The first chat to show the band in a new repository asks up to three questions. Each has a default and a **Skip** button.

1. **Is this chat the one you steer from?** The default is **Yes**, so this chat coordinates work across the repository.
2. **Which parts of the project are lanes?** The default suggests up to three top-level folders with the most tracked files. Accept the suggestion, enter folder names, or choose **One lane** to use the repository name.
3. **How does a change go live here?** Enter the command your project uses or choose **Nothing yet**, the default. The coordinating chat uses this command only after you answer Yes on its go-live card.

You can start working before you answer. The initial setup uses one lane named after the repository, this chat as the coordinating chat and no go-live command. **Skip** leaves the current choice in place. To edit your choices later, open **Crew → Set-up**. An existing `tracks.json` or `signalbox.tracks.json` supplies the lanes and bypasses the first-run questions.

## Local data and motion

The plugin reads Git and writes its own local data, including chat heartbeats, tickets, decisions, set-up answers and the activity log, in the `oh-my-clawd/` subfolder of your Claude config directory (`~/.claude/` by default, or `CLAUDE_CONFIG_DIR`). Merge analysis uses a scratch bare repository in the system temp folder. The plugin never fetches from Git remotes. It reads the remote information already stored in your local repository. Actions in the panel go to the coordinating chat. The plugin itself never changes, merges or releases your repository.

In the plugin settings, turn **Motion** (`motion`) off for steady lights and still pictures of the current state.

## Licence

The code is source-available under the Functional Source License (FSL-1.1-MIT). Each release converts to MIT two years after publication. The Clawd critters, the Interlock look and the Oh My Clawd name are excluded. [Licence](LICENSE)

Some code was adapted from Aleksei Volodin’s lot-map via Signalbox. [Third-party notices](THIRD-PARTY-NOTICES.md)

Oh My Clawd is an independent project. It is not made or endorsed by Anthropic or OpenAI.

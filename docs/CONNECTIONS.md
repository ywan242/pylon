# Setting up a connection

Adding one starts a task that sets it up (`setUp`, src/main.js); an agent that adds one itself
(`pyl add`) sets it up in its own conversation. Either way the connection keeps who is at it and how
far it is (`c.setup`, src/settingup.js), and its page, the Connections list and the left panel show that.

- Whoever sets it up reports with `pyl setup <conn> now | done --works … --untested … | problem`.
- A row under Connections in the left panel while it goes on; with a blue dot once it's ready, until
  its page or conversation is opened. A click opens the conversation.
- A setup that ends ready, with nothing failed, signed out or left over, archives its conversation.
  "Ask for more" on the page (or a reply in it) brings it back and goes on with it.
- A turn that ends without a report leaves it "not finished", with Carry on. An agent that only saved
  a connection, and never reported, isn't setting it up any more.

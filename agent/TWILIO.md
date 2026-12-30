# Twilio guide

Conversation Relay turns the guard's speech into text, sends it to our WebSocket, and speaks the text we send back.

## Before the first call

1. Upgrade the account. Conversation Relay isn't available on a trial.
2. In the Twilio Console, accept the Predictive and Generative AI/ML Features Addendum.
3. Buy one US local number with voice.
4. Turn on calling permission for each country you'll ring, including India for your own tests.
5. Give Twilio a public `https` address. For local work, use a tunnel.

## Starting the conversation

Twilio asks our webhook what to do. We answer with:

```xml
<Response>
  <Connect action="https://YOUR_HOST/twilio/call-ended">
    <ConversationRelay
        url="wss://YOUR_HOST/twilio/relay"
        dtmfDetection="true"
        interruptible="any">
      <Parameter name="call_id" value="call_52b0" />
    </ConversationRelay>
  </Connect>
</Response>
```

## Messages from Twilio

| `type` | Important fields | What to do |
|---|---|---|
| `setup` | `sessionId`, `callSid`, `from`, `direction`, `customParameters` | Match the call to its `call_id` |
| `prompt` | `voicePrompt`, `lang`, `last` | Send to the model when `last` is true |
| `interrupt` | `utteranceUntilInterrupt`, `durationUntilInterruptMs` | Stop the model and trim the history |
| `dtmf` | `digit` | 0 is stop, 9 is return home |
| `error` | `description` | Log it |

## Messages to Twilio

| `type` | Important fields | Use |
|---|---|---|
| `text` | `token`, `last`, `interruptible` | Speak. Send pieces with `last: false`, then finish with `last: true` |
| `language` | `ttsLanguage`, `transcriptionLanguage` | Switch language |
| `config` | `language`, `session` | Change settings during the call |
| `end` | `handoffData` | Finish. `handoffData` is a string, so turn JSON into text first |

```json
{ "type": "text", "token": "Moving in now.", "last": true }
```

## Settings worth trying

| Setting | Why |
|---|---|
| `hints` | Helps it hear zone names. Build the list from `shared/zones.json` |
| `ignoreBackchannel` | Stops "yeah" and "okay" from interrupting. **Be careful:** "yes" must still count as a confirmation |
| `interruptSensitivity` | Lower it if background noise keeps interrupting |
| `echoPromptFiltering` | Stops the agent from hearing itself |

## Cost

| Item | Published US price |
|---|---|
| Conversation Relay | $0.07 a minute |
| Call to a US number | $0.014 a minute |
| Incoming call to a US local number | $0.0085 a minute |
| US local number | $1.15 a month |

Calls to Indian mobiles cost more. The model is charged separately. Use text mode for everyday work, and check prices on Twilio's site before a long testing session.

## Sources

- https://www.twilio.com/docs/voice/conversationrelay/websocket-messages
- https://www.twilio.com/docs/voice/conversationrelay/conversationrelay-noun
- https://www.twilio.com/docs/voice/conversationrelay/best-practices
- https://twilio.com/en-us/products/conversational-ai/pricing
- https://quiq.com/blog/twilio-voice-pricing/ (third party, for voice rates)

package main

// The two ways of talking to an AI service: Anthropic's Messages API, and the chat completions API that OpenAI and many others
// share. Both can ask for tools to be run and are told what came of it.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type aiTool struct {
	Name, About string
	Schema      M
}

type aiCall struct {
	ID, Name string
	Args     json.RawMessage
}

type aiResult struct {
	ID, Text string
	Failed   bool
}

// convo is one conversation with a model. next sends what there is and gets the answer; give adds what the tools returned.
type convo interface {
	next(context.Context) (string, []aiCall, error)
	give([]aiResult)
}

const claudeURL = "https://api.anthropic.com"

const aiMaxTokens = 8000

var aiWait = 20 * time.Second // between tries; shorter in the tests

var aiHTTP = &http.Client{Timeout: 3 * time.Minute}

// postJSON sends one request and reads the answer. The address holds no secrets, so errors may name it.
func postJSON(ctx context.Context, url string, head map[string]string, q, res any) error {
	b, err := json.Marshal(q)
	if err != nil {
		return err
	}
	for try := 0; ; try++ {
		r, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(b))
		if err != nil {
			return errors.New("the address of the AI service is not valid")
		}
		r.Header.Set("Content-Type", "application/json")
		for k, v := range head {
			r.Header.Set(k, v)
		}
		p, err := aiHTTP.Do(r)
		if err != nil {
			return errors.New("the AI service could not be reached from this server")
		}
		body, _ := io.ReadAll(io.LimitReader(p.Body, 8<<20))
		p.Body.Close()
		// Money held for requests still being counted is released by itself.
		held := p.StatusCode == 402 && bytes.Contains(body, []byte("in-flight"))
		if (held || p.StatusCode == 429 || p.StatusCode >= 500) && try < 3 {
			wait := time.Duration(try+1) * aiWait / 2
			if n, err := strconv.Atoi(p.Header.Get("Retry-After")); err == nil && n > 0 {
				wait = min(time.Duration(n)*time.Second, 2*time.Minute)
			}
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(wait):
			}
			continue
		}
		if p.StatusCode != 200 {
			var e struct {
				Error struct{ Message string }
			}
			json.Unmarshal(body, &e)
			msg := e.Error.Message
			switch {
			case p.StatusCode == 401:
				msg = "the API key was not accepted"
			case msg == "":
				msg = fmt.Sprintf("it answered with status %d", p.StatusCode)
			}
			return errors.New("AI service: " + msg)
		}
		if json.Unmarshal(body, res) != nil {
			return errors.New("the AI service sent an answer that could not be read")
		}
		return nil
	}
}

/* ---------- Claude ---------- */

type claudeConvo struct {
	c     aiConf
	sys   string
	tools []M
	msgs  []M
}

func (c *claudeConvo) next(ctx context.Context) (string, []aiCall, error) {
	var res struct {
		Content []json.RawMessage
		Stop    string `json:"stop_reason"`
	}
	base := claudeURL
	if c.c.Base != "" {
		base = c.c.Base
	}
	err := postJSON(ctx, base+"/v1/messages", map[string]string{"x-api-key": c.c.Key, "anthropic-version": "2023-06-01"},
		M{"model": c.c.model(), "max_tokens": aiMaxTokens, "system": c.sys, "tools": c.tools, "messages": c.msgs}, &res)
	if err != nil {
		return "", nil, err
	}
	text, calls := []string{}, []aiCall{}
	for _, raw := range res.Content {
		var b struct {
			Type, Text, ID, Name string
			Input                json.RawMessage
		}
		json.Unmarshal(raw, &b)
		switch b.Type {
		case "text":
			text = append(text, b.Text)
		case "tool_use":
			calls = append(calls, aiCall{b.ID, b.Name, b.Input})
		}
	}
	// The answer goes back exactly as it came.
	c.msgs = append(c.msgs, M{"role": "assistant", "content": res.Content})
	if res.Stop == "max_tokens" && len(calls) > 0 {
		return "", nil, errors.New("the answer of the AI service was cut off")
	}
	return strings.Join(text, "\n"), calls, nil
}

func (c *claudeConvo) give(l []aiResult) {
	content := []M{}
	for _, r := range l {
		content = append(content, M{"type": "tool_result", "tool_use_id": r.ID, "content": r.Text, "is_error": r.Failed})
	}
	c.msgs = append(c.msgs, M{"role": "user", "content": content})
}

/* ---------- OpenAI and compatible ---------- */

type openaiConvo struct {
	c     aiConf
	tools []M
	msgs  []any
}

func (c *openaiConvo) next(ctx context.Context) (string, []aiCall, error) {
	var res struct {
		Choices []struct{ Message json.RawMessage }
	}
	base := "https://api.openai.com/v1"
	if c.c.Base != "" {
		base = c.c.Base
	}
	q := M{"model": c.c.model(), "messages": c.msgs, "tools": c.tools}
	// OpenRouter holds money for the longest answer a request allows, which without a limit is the most the model can write.
	// OpenAI's own newer models refuse this field, so only OpenRouter gets it.
	if strings.Contains(base, "openrouter.ai") {
		q["max_tokens"] = aiMaxTokens
	}
	err := postJSON(ctx, base+"/chat/completions", map[string]string{"Authorization": "Bearer " + c.c.Key}, q, &res)
	if err != nil {
		return "", nil, err
	}
	if len(res.Choices) == 0 {
		return "", nil, errors.New("the AI service sent no answer")
	}
	var m struct {
		Content   string
		ToolCalls []struct {
			ID       string
			Function struct{ Name, Arguments string }
		} `json:"tool_calls"`
	}
	json.Unmarshal(res.Choices[0].Message, &m)
	c.msgs = append(c.msgs, res.Choices[0].Message)
	calls := []aiCall{}
	for _, t := range m.ToolCalls {
		calls = append(calls, aiCall{t.ID, t.Function.Name, json.RawMessage(t.Function.Arguments)})
	}
	return m.Content, calls, nil
}

func (c *openaiConvo) give(l []aiResult) {
	for _, r := range l {
		c.msgs = append(c.msgs, M{"role": "tool", "tool_call_id": r.ID, "content": r.Text})
	}
}

/* ---------- ---------- */

type aiTurn struct {
	Mine bool // said by the model
	Text string
}

// newConvo starts a conversation: what came before, then the new question.
func newConvo(c aiConf, system string, tools []aiTool, before []aiTurn, ask string) convo {
	turns := append(append([]aiTurn{}, before...), aiTurn{false, ask})
	// Both services want the speakers to take turns, starting with the person.
	joined := []aiTurn{}
	for _, t := range turns {
		if n := len(joined); n > 0 && joined[n-1].Mine == t.Mine {
			joined[n-1].Text += "\n\n" + t.Text
		} else if n > 0 || !t.Mine {
			joined = append(joined, t)
		}
	}
	role := map[bool]string{false: "user", true: "assistant"}
	if c.Provider == "openai" {
		o := &openaiConvo{c: c, msgs: []any{M{"role": "system", "content": system}}}
		for _, t := range tools {
			o.tools = append(o.tools, M{"type": "function", "function": M{"name": t.Name, "description": t.About, "parameters": t.Schema}})
		}
		for _, t := range joined {
			o.msgs = append(o.msgs, M{"role": role[t.Mine], "content": t.Text})
		}
		return o
	}
	a := &claudeConvo{c: c, sys: system}
	for _, t := range tools {
		a.tools = append(a.tools, M{"name": t.Name, "description": t.About, "input_schema": t.Schema})
	}
	for _, t := range joined {
		a.msgs = append(a.msgs, M{"role": role[t.Mine], "content": t.Text})
	}
	return a
}

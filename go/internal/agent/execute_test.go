package agent

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/deploydock/deploydock/go/internal/client"
	"github.com/deploydock/deploydock/go/internal/config"
	"github.com/deploydock/deploydock/go/internal/engine"
)

type fakeRunner struct {
	fn func(context.Context, engine.Request) error
}

func (f fakeRunner) Execute(ctx context.Context, req engine.Request) error {
	return f.fn(ctx, req)
}

func TestExecuteCommandUnblocksWatcherAndForwardsImageRef(t *testing.T) {
	var (
		mu         sync.Mutex
		gotEvents  []client.Event
		gotResults []client.CommandResult
	)

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/agents/agent-1/events":
			var batch struct {
				Events []client.Event `json:"events"`
			}
			if err := json.NewDecoder(r.Body).Decode(&batch); err != nil {
				t.Fatalf("decode events: %v", err)
			}
			mu.Lock()
			gotEvents = append(gotEvents, batch.Events...)
			mu.Unlock()
			_, _ = w.Write([]byte(`{"accepted":1,"rejected":0}`))
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/agents/agent-1/commands/cmd-1/result":
			var res client.CommandResult
			if err := json.NewDecoder(r.Body).Decode(&res); err != nil {
				t.Fatalf("decode result: %v", err)
			}
			mu.Lock()
			gotResults = append(gotResults, res)
			mu.Unlock()
			_, _ = w.Write([]byte(`{"command_id":"cmd-1","status":"succeeded"}`))
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/agents/agent-1/commands/cmd-1":
			_, _ = w.Write([]byte(`{"id":"cmd-1","status":"running","cancel_requested":false}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	state := &config.State{
		ControlPlaneURL: server.URL,
		AgentID:         "agent-1",
		AgentToken:      "tok",
	}
	cmd := &client.Command{
		ID:         "cmd-1",
		ClaimToken: "claim-1",
		Payload: client.DeployPayload{
			DeploymentID: "dep-1",
			Kind:         "deploy",
			App: client.AppSpec{
				Name:          "api",
				RepositoryURL: "https://example.com/repo.git",
				Branch:        "main",
				AppPath:       "/srv/api",
				Port:          8000,
				ContainerBase: "api",
			},
		},
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	log := slog.New(slog.NewTextHandler(io.Discard, nil))

	err := executeCommandWithRunner(ctx, log, client.New(server.URL), state, cmd, func(sink engine.EventSink) commandRunner {
		return fakeRunner{fn: func(_ context.Context, _ engine.Request) error {
			sink.Emit(map[string]any{
				"type":             "deployment_completed",
				"commit_sha":       "abc123",
				"image_ref":        "deploydock/api:dep-1",
				"duration_seconds": 3,
			})
			return nil
		}}
	})
	if err != nil {
		t.Fatalf("executeCommandWithRunner: %v", err)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(gotResults) != 1 || !gotResults[0].Succeeded {
		t.Fatalf("expected 1 succeeded result, got %+v", gotResults)
	}
	if len(gotEvents) != 1 || gotEvents[0].ImageRef != "deploydock/api:dep-1" {
		t.Fatalf("expected ImageRef forwarded, got %+v", gotEvents)
	}
}

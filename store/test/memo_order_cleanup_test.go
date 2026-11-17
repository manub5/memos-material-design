package test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/store"
)

func TestMemoOrderCleanupOnDelete(t *testing.T) {
	for _, mode := range []string{"direct", "policy", "space", "user"} {
		t.Run(mode, func(t *testing.T) {
			ctx := context.Background()
			ts := NewTestingStore(ctx, t)
			defer ts.Close()
			owner, err := createTestingHostUser(ctx, ts)
			require.NoError(t, err)
			var space *store.Space
			var spaceID *int32
			if mode != "user" {
				space, err = ts.CreateSpace(ctx, &store.Space{UID: "cleanup-space", Title: "Cleanup"}, owner.ID)
				require.NoError(t, err)
				spaceID = &space.ID
			}
			memo, err := ts.CreateMemo(ctx, &store.Memo{UID: "cleanup-memo", CreatorID: owner.ID, Visibility: store.Private, SpaceID: spaceID})
			require.NoError(t, err)
			if mode == "policy" || mode == "user" {
				_, err = ts.CreateMemoComment(ctx, &store.Memo{UID: "cleanup-comment", CreatorID: owner.ID, Content: "comment", Visibility: store.Private}, memo.ID, owner.ID)
				require.NoError(t, err)
			}
			other, err := ts.CreateUser(ctx, &store.User{Username: "cleanup-other", Role: store.RoleUser, PasswordHash: "hash"})
			require.NoError(t, err)
			preserved, err := ts.CreateMemo(ctx, &store.Memo{UID: "cleanup-preserved", CreatorID: other.ID, Visibility: store.Private})
			require.NoError(t, err)
			_, err = ts.GetDriver().GetDB().ExecContext(ctx, orderRankUpdateQuery(), int64(321), preserved.ID)
			require.NoError(t, err)
			switch mode {
			case "direct":
				err = ts.DeleteMemo(ctx, &store.DeleteMemo{ID: memo.ID})
			case "policy":
				_, err = ts.DeleteMemoWithPolicy(ctx, &store.DeleteMemoWithPolicy{MemoID: memo.ID, ActorUserID: owner.ID})
			case "space":
				_, err = ts.DeleteSpace(ctx, &store.DeleteSpace{ID: space.ID, ActorUserID: owner.ID})
			case "user":
				_, err = ts.DeleteUser(ctx, &store.DeleteUser{ID: owner.ID})
			}
			require.NoError(t, err)
			var count int
			require.NoError(t, ts.GetDriver().GetDB().QueryRowContext(ctx, "SELECT COUNT(*) FROM memo_order o WHERE NOT EXISTS (SELECT 1 FROM memo m WHERE m.id = o.memo_id)").Scan(&count))
			require.Zero(t, count, "positions must be removed in the deletion transaction")
			if mode == "user" {
				query := "SELECT COUNT(*) FROM memo_order_revision WHERE creator_id = ?"
				if getDriverFromEnv() == "postgres" {
					query = "SELECT COUNT(*) FROM memo_order_revision WHERE creator_id = $1"
				}
				require.NoError(t, ts.GetDriver().GetDB().QueryRowContext(ctx, query, owner.ID).Scan(&count))
				require.Zero(t, count, "memo deletion triggers must not leave an owner revision")
			}
			query := "SELECT rank FROM memo_order WHERE memo_id = ?"
			if getDriverFromEnv() == "mysql" {
				query = "SELECT `rank` FROM memo_order WHERE memo_id = ?"
			}
			if getDriverFromEnv() == "postgres" {
				query = "SELECT rank FROM memo_order WHERE memo_id = $1"
			}
			var rank int64
			require.NoError(t, ts.GetDriver().GetDB().QueryRowContext(ctx, query, preserved.ID).Scan(&rank))
			require.Equal(t, int64(321), rank, "another owner's valid rank must be unchanged")
		})
	}
}

func TestMemoOrderCleanupMigration(t *testing.T) {
	ctx := context.Background()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()
	owner, err := createTestingHostUser(ctx, ts)
	require.NoError(t, err)
	memo, err := ts.CreateMemo(ctx, &store.Memo{UID: "valid-cleanup", CreatorID: owner.ID, Visibility: store.Private})
	require.NoError(t, err)
	_, err = ts.GetDriver().GetDB().ExecContext(ctx, orderRankUpdateQuery(), int64(321), memo.ID)
	require.NoError(t, err)
	// The revision table has no FK on any driver; old SQLite also allowed orphan positions.
	_, err = ts.GetDriver().GetDB().ExecContext(ctx, "INSERT INTO memo_order_revision (creator_id, revision) VALUES (999999, 12)")
	require.NoError(t, err)
	if getDriverFromEnv() == "sqlite" {
		_, err = ts.GetDriver().GetDB().ExecContext(ctx, "INSERT INTO memo_order (memo_id, creator_id, rank) VALUES (999999, 999999, -1024)")
		require.NoError(t, err)
	}
	setSchemaVersion(ctx, t, ts, "26.10.2")
	require.NoError(t, ts.Migrate(ctx))
	var count int
	require.NoError(t, ts.GetDriver().GetDB().QueryRowContext(ctx, "SELECT COUNT(*) FROM memo_order_revision WHERE creator_id = 999999").Scan(&count))
	require.Zero(t, count)
	require.NoError(t, ts.GetDriver().GetDB().QueryRowContext(ctx, "SELECT COUNT(*) FROM memo_order WHERE memo_id = 999999").Scan(&count))
	require.Zero(t, count)
	require.NoError(t, ts.Migrate(ctx), "rerunning migration is a no-op")
	query := "SELECT rank FROM memo_order"
	if getDriverFromEnv() == "mysql" {
		query = "SELECT `rank` FROM memo_order"
	}
	var rank int64
	require.NoError(t, ts.GetDriver().GetDB().QueryRowContext(ctx, query).Scan(&rank))
	require.Equal(t, int64(321), rank, "valid positions must not be renumbered")
}

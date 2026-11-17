package test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func TestMoveMemoVisibleCollection(t *testing.T) {
	ctx := context.Background()
	ts := NewTestService(t)
	defer ts.Cleanup()
	owner, err := ts.CreateRegularUser(ctx, "visible-owner")
	require.NoError(t, err)
	ownerCtx := ts.CreateUserContext(ctx, owner.ID)
	space, err := ts.Store.CreateSpace(ctx, &store.Space{UID: "visible-space", Title: "Visible"}, owner.ID)
	require.NoError(t, err)
	var memos []*store.Memo
	for i, uid := range []string{"a", "x", "b", "c"} {
		memo := &store.Memo{UID: "visible-" + uid, CreatorID: owner.ID, Visibility: store.Private}
		if uid == "x" {
			memo.Visibility = store.SpaceAudience
			memo.SpaceID = &space.ID
		}
		memo, err = ts.Store.CreateMemo(ctx, memo)
		require.NoError(t, err)
		_, err = ts.Store.GetDriver().GetDB().ExecContext(ctx, "UPDATE memo_order SET rank = ? WHERE memo_id = ?", (i+1)*1024, memo.ID)
		require.NoError(t, err)
		memos = append(memos, memo)
	}
	// Model a removed membership without changing the memo's independent audience.
	_, err = ts.Store.GetDriver().GetDB().ExecContext(ctx, "DELETE FROM space_member WHERE space_id = ? AND user_id = ?", space.ID, owner.ID)
	require.NoError(t, err)
	_, err = ts.Service.MoveMemo(ownerCtx, &apipb.MoveMemoRequest{Name: "memos/visible-c", Before: new("memos/visible-a"), After: new("memos/visible-b")})
	require.NoError(t, err)
	feed, err := ts.Service.ListMemos(ownerCtx, &apipb.ListMemosRequest{OrderBy: "manual"})
	require.NoError(t, err)
	var names []string
	for _, memo := range feed.Memos {
		names = append(names, memo.Name)
	}
	require.Equal(t, []string{"memos/visible-a", "memos/visible-c", "memos/visible-b"}, names)
	_, err = ts.Service.MoveMemo(ownerCtx, &apipb.MoveMemoRequest{Name: "memos/visible-x"})
	require.Equal(t, codes.PermissionDenied, status.Code(err))
}

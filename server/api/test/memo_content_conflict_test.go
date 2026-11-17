package test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/fieldmaskpb"

	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func TestUpdateMemoContentPreconditionRequiresCurrentMembership(t *testing.T) {
	ctx := context.Background()
	ts := NewTestService(t)
	defer ts.Cleanup()
	owner, err := ts.CreateRegularUser(ctx, "removed-content-owner")
	require.NoError(t, err)
	space, err := ts.Store.CreateSpace(ctx, &store.Space{UID: "removed-content-space", Title: "Content"}, owner.ID)
	require.NoError(t, err)
	memo, err := ts.Store.CreateMemo(ctx, &store.Memo{UID: "removed-content", CreatorID: owner.ID, Content: "private original", Visibility: store.SpaceAudience, SpaceID: &space.ID})
	require.NoError(t, err)
	_, err = ts.Store.GetDriver().GetDB().ExecContext(ctx, "DELETE FROM space_member WHERE space_id = ? AND user_id = ?", space.ID, owner.ID)
	require.NoError(t, err)
	for _, expected := range []string{"private original", "incorrect guess"} {
		_, err := ts.Service.UpdateMemo(ts.CreateUserContext(ctx, owner.ID), &apipb.UpdateMemoRequest{
			Memo:       &apipb.Memo{Name: "memos/removed-content", Content: "replacement"},
			UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"content"}}, ExpectedContent: &expected,
		})
		require.Equal(t, codes.PermissionDenied, status.Code(err), "content guesses must not affect authorization errors")
		require.Equal(t, "permission denied", status.Convert(err).Message())
	}
	got, err := ts.Store.GetMemo(ctx, &store.FindMemo{ID: &memo.ID})
	require.NoError(t, err)
	require.Equal(t, "private original", got.Content)
}

func TestUpdateMemoContentPrecondition(t *testing.T) {
	for _, tc := range []struct {
		name     string
		content  string
		expected *string
		paths    []string
		wantCode codes.Code
	}{
		{"legacy", "original", nil, []string{"content"}, codes.OK},
		{"matching", "original", new("original"), []string{"content"}, codes.OK},
		{"empty matching", "", new(""), []string{"content"}, codes.OK},
		{"stale", "remote edit", new("original"), []string{"content", "color"}, codes.FailedPrecondition},
		{"empty stale", "remote edit", new(""), []string{"content"}, codes.FailedPrecondition},
		{"missing content mask", "original", new("original"), []string{"color"}, codes.InvalidArgument},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			ts := NewTestService(t)
			defer ts.Cleanup()
			owner, err := ts.CreateRegularUser(ctx, "content-owner")
			require.NoError(t, err)
			ownerCtx := ts.CreateUserContext(ctx, owner.ID)
			memo, err := ts.Service.CreateMemo(ownerCtx, &apipb.CreateMemoRequest{Memo: &apipb.Memo{Content: tc.content}})
			require.NoError(t, err)
			revision, err := ts.Store.MemoOrderRevision(ctx, owner.ID)
			require.NoError(t, err)
			_, err = ts.Service.UpdateMemo(ownerCtx, &apipb.UpdateMemoRequest{
				Memo:       &apipb.Memo{Name: memo.Name, Content: "local edit", Color: apipb.MemoColor_MEMO_COLOR_ROSE},
				UpdateMask: &fieldmaskpb.FieldMask{Paths: tc.paths}, ExpectedContent: tc.expected,
			})
			require.Equal(t, tc.wantCode, status.Code(err))
			got, getErr := ts.Service.GetMemo(ownerCtx, &apipb.GetMemoRequest{Name: memo.Name})
			require.NoError(t, getErr)
			if tc.wantCode == codes.OK {
				require.Equal(t, "local edit", got.Content)
			} else {
				require.Equal(t, tc.content, got.Content)
				require.Equal(t, memo.Color, got.Color)
				after, revErr := ts.Store.MemoOrderRevision(ctx, owner.ID)
				require.NoError(t, revErr)
				require.Equal(t, revision, after, "rejected updates must not write")
				require.NotContains(t, status.Convert(err).Message(), tc.content)
			}
		})
	}
}

func TestUpdateMemoContentPreconditionDoesNotDiscloseContent(t *testing.T) {
	ctx := context.Background()
	ts := NewTestService(t)
	defer ts.Cleanup()
	owner, err := ts.CreateRegularUser(ctx, "content-owner")
	require.NoError(t, err)
	other, err := ts.CreateRegularUser(ctx, "content-other")
	require.NoError(t, err)
	ownerCtx := ts.CreateUserContext(ctx, owner.ID)
	memo, err := ts.Service.CreateMemo(ownerCtx, &apipb.CreateMemoRequest{Memo: &apipb.Memo{Content: "private original"}})
	require.NoError(t, err)
	_, err = ts.Service.UpdateMemo(ts.CreateUserContext(ctx, other.ID), &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name, Content: "replace"},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"content"}}, ExpectedContent: new("wrong"),
	})
	require.Equal(t, codes.PermissionDenied, status.Code(err))
	require.NotContains(t, status.Convert(err).Message(), "private original")
}

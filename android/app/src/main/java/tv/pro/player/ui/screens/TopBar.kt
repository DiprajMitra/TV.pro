package tv.pro.player.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import tv.pro.player.ui.theme.Ink

/**
 * The top bar.
 *
 * The search field is always on screen rather than behind a button: a viewer
 * looking for a channel wants to type the name, not to go looking for the
 * search.
 */
@Composable
fun TopBar(
    query: String,
    onQueryChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    onOpenMenu: (() -> Unit)? = null,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .background(Ink.Ink900)
            .padding(horizontal = 14.dp, vertical = 10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "TV.Pro",
                style = MaterialTheme.typography.headlineSmall,
                color = Ink.Text,
            )

            Spacer(Modifier.weight(1f))

            if (onOpenMenu != null) {
                IconButton(onClick = onOpenMenu) {
                    Icon(
                        imageVector = Icons.Filled.Menu,
                        contentDescription = "The settings",
                        tint = Ink.TextMuted,
                    )
                }
            }
        }

        Spacer(Modifier.height(10.dp))

        OutlinedTextField(
            value = query,
            onValueChange = onQueryChange,
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            placeholder = {
                Text(
                    text = "Search channels",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Ink.TextFaint,
                )
            },
            leadingIcon = {
                Icon(
                    imageVector = Icons.Filled.Search,
                    contentDescription = null,
                    tint = Ink.TextFaint,
                )
            },
            trailingIcon = {
                if (query.isNotEmpty()) {
                    IconButton(onClick = { onQueryChange("") }) {
                        Icon(
                            imageVector = Icons.Filled.Close,
                            contentDescription = "Clear the search",
                            tint = Ink.TextFaint,
                        )
                    }
                }
            },
            shape = RoundedCornerShape(12.dp),
            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                imeAction = ImeAction.Search,
            ),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = Ink.Ink800,
                unfocusedContainerColor = Ink.Ink800,
                focusedBorderColor = Ink.Accent.copy(alpha = 0.6f),
                unfocusedBorderColor = Ink.Border,
                focusedTextColor = Ink.Text,
                unfocusedTextColor = Ink.Text,
                cursorColor = Ink.Accent,
            ),
        )
    }
}
